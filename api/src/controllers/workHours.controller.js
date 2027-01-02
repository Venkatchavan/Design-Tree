import { addHours } from '../utils/workHours.js';
import { WorkEntry } from '../models/WorkEntry.js';
import { SpocEntry } from '../models/SpocEntry.js';
import { User } from '../models/User.js';
import { Team } from '../models/Team.js';
import { narrowByProject, projectScopeIds } from '../utils/projectScope.js';
import { directorEntryScope } from './workEntries.controller.js';
import { workDate, workDateFilter } from '../utils/workDates.js';
import { reportingEmployeeIds } from '../utils/reportingEmployees.js';
import { approverScope } from '../utils/approverScope.js';

export async function listWorkHours(req,res,next) {
  try {
    const filter={};
    const isLead=req.user.role==='team_lead';
    // Directors (AD/TD/ATD) keep the stricter team-project + team-member scope below.
    const reporting=isLead?await reportingEmployeeIds(req.user):null;
    // A TL reads the hours of their reporting team on any project; others stay project-scoped.
    if(!(isLead&&reporting)) narrowByProject(filter,'project',await projectScopeIds(req.user));
    if(isLead&&reporting) (filter.$and??=[]).push({employee:{$in:reporting}});
    if(req.query.mine==='true') {
      const me=await User.findById(req.user.id).select('employee');
      filter.employee=me?.employee ?? {$in:[]};
    } else if(req.query.employee) filter.employee=req.query.employee;
    if(req.query.team) {
      const team=await Team.findById(req.query.team);
      if(!team) return res.status(404).json({message:'Team not found.'});
      const members=(team.members??[]).map(m=>m.employee);
      filter.$and=[{employee:{$in:members}}];
    }
    const scope=await directorEntryScope(req.user,req.query.team);
    if(scope!==null) (filter.$and??=[]).push(scope.length?{$or:scope}:{_id:{$in:[]}});
    try {const dates=workDateFilter(req.query);if(dates) filter.date=dates;}
    catch(err){return res.status(400).json({message:err.message});}
    const limit=Math.min(200,Math.max(1,Math.floor(Number(req.query.limit)||100)));
    const offset=Math.max(0,Math.floor(Number(req.query.offset)||0));
    // Merge sorted prefixes: any item in the combined page must be in either
    // source's first offset+limit records. Ties use source then original id.
    // Authorization stays on the original source's primary project/employee.
    // A selected report project then matches primary or saved secondary hours
    // within those authorized sources; it grants no project/document authority.
    const workFilter={...filter}, spocFilter={...filter};
    if(req.query.project) {
      workFilter.$and=[...(filter.$and??[]),{$or:[{project:req.query.project},{'otherHours.project':req.query.project}]}];
      spocFilter.$and=[...(filter.$and??[]),{project:req.query.project}];
    }
    const load=(Model,sourceFilter)=>{
      const query=Model.find(sourceFilter).sort({date:-1,_id:-1}).limit(offset+limit)
        .populate('employee','firstName lastName empId designation department branch')
        .populate('project','name code jobNumber branch');
      if(Model === WorkEntry) query.populate('otherHours.project','name code jobNumber branch');
      return query.lean();
    };
    const [work,spoc,workCount,spocCount]=await Promise.all([load(WorkEntry,workFilter),load(SpocEntry,spocFilter),WorkEntry.countDocuments(workFilter),SpocEntry.countDocuments(spocFilter)]);
    const normalize=(e,source)=>{
      const key=`${source}:${e._id}`,service=e.service??e.employee?.department??null;
      const activities=source==='SpocEntry'?e.areas:[{key:e.category??e.type??'Work',update:e.notes??e.taskActivity??e.deliverable??e.drawing??'',hours:e.hours},...(e.otherHours??[]).map(r=>({key:'Other project',project:r.project,update:[r.project?.name??'Saved other project',r.taskActivity].filter(Boolean).join(' · '),hours:r.hours}))];
      const notes=source==='SpocEntry'?(e.areas??[]).map(a=>`${a.key}: ${a.update??''} (${a.hours??0}h)`).join('\n'):e.notes;
      const allocations=[{key,component:'primary',project:e.project,stage:e.stage||null,service,hours:source==='WorkEntry'?e.hours:e.totalHours,activities:source==='WorkEntry'?activities.slice(0,1):activities,notes},
        ...(source==='WorkEntry'?(e.otherHours??[]).map((r,index)=>({key:`${key}:other:${index}`,component:'other',project:r.project,taskActivity:r.taskActivity,stage:null,service,hours:r.hours??0,activities:[activities[index+1]],notes:r.taskActivity||'Saved other-project hours; stage not recorded.'})):[])];
      const reportAllocations=allocations.filter(allocation=>!req.query.project || String(allocation.project?._id??allocation.project)===String(req.query.project));
      const reportHours=reportAllocations.reduce((sum,allocation)=>addHours(sum,allocation.hours),0);
      // Original project/stage/activities remain source context. Report
      // consumers use reportAllocations and reportHours for scoped summaries.
      return {...e,source,sourceId:String(e._id),key,sourceRecord:e,
        workDate:e.date?workDate(e.date):null,stage:e.stage||null,service,
        primaryHours:source==='WorkEntry'?e.hours:e.totalHours,
        hours:reportHours,reportHours,reportAllocations,activities,notes,
      };
    };
    const items=[...work.map(e=>normalize(e,'WorkEntry')),...spoc.map(e=>normalize(e,'SpocEntry'))]
      .sort((a,b)=>(Number(new Date(b.date))||0)-(Number(new Date(a.date))||0)||a.source.localeCompare(b.source)||b.sourceId.localeCompare(a.sourceId)).slice(offset,offset+limit);
    return res.json({items,total:workCount+spocCount,offset,limit,period:{from:req.query.date??req.query.from??null,to:req.query.date??req.query.to??null,timeZone:'Asia/Kolkata'}});
  }catch(err){next(err);}
}

// 13 Nov 2026: TL and above see, for the people in their scope, the man-hours
// spent on each project stage and the login hours from sign-in / sign-out.
// Same scope as listWorkHours (TL: reporting team; AD / TD / ATD: their teams;
// leadership: everything they may read). Optional ?from=&to= (YYYY-MM-DD) and ?project=.
export async function teamStageHours(req,res,next) {
  try {
    const { AttendanceDay } = await import('../models/AttendanceDay.js');
    const filter={};
    const isLead=req.user.role==='team_lead';
    const reporting=isLead?await reportingEmployeeIds(req.user):null;
    // 09 Dec 2026: a TL's people = reporting chain + the people the approver scope
    // adds (led / PTL teams), the same list as the Login hours tab.
    let teamIds=null;
    if(isLead&&reporting){
      const approvers=await approverScope(req.user);
      teamIds=[...new Set([...reporting.map(String),...(approvers.ids??[]).map(String)])];
    }
    if(!(isLead&&reporting)) narrowByProject(filter,'project',await projectScopeIds(req.user));
    if(teamIds) (filter.$and??=[]).push({employee:{$in:teamIds}});
    const scope=await directorEntryScope(req.user);
    if(scope!==null) (filter.$and??=[]).push(scope.length?{$or:scope}:{_id:{$in:[]}});
    // From after To is swapped rather than rejected.
    const range={...req.query};
    const isDay=(v)=>/^\d{4}-\d{2}-\d{2}$/.test(v??'');
    if(!range.date&&isDay(range.from)&&isDay(range.to)&&range.from>range.to) [range.from,range.to]=[range.to,range.from];
    let dates;
    try {dates=workDateFilter(range);if(dates) filter.date=dates;}
    catch(err){return res.status(400).json({message:err.message});}
    const want=req.query.project?String(req.query.project):null;
    if(want) (filter.$and??=[]).push({$or:[{project:want},{'otherHours.project':want}]});
    // Pending and approved updates count; Needs Attention (revise) ones do not.
    filter.status={$in:['Pending','Approved']};
    const entries=await WorkEntry.find(filter).select('employee project stage hours date status otherHours')
      .populate('employee','firstName lastName empId designation department')
      .populate('project','name code jobNumber')
      .populate('otherHours.project','name code jobNumber').lean();
    const newPerson=(employee)=>({employee,manHours:0,loginHours:0,days:0,noSignOutDays:0,extraHours:0,extraPending:0,loginRaw:0});
    const stageMap=new Map(), people=new Map();
    for(const e of entries){
      // Man-hours = primary hours + saved other-project hours, each credited to its own project.
      const parts=[];
      if(e.project&&(!want||String(e.project._id)===want)) parts.push({project:e.project,stage:e.stage||'Not recorded',hours:e.hours??0});
      for(const r of e.otherHours??[]) if(r?.project&&(!want||String(r.project._id)===want)) parts.push({project:r.project,stage:'Other project (stage not recorded)',hours:r.hours??0});
      for(const part of parts){
        const key=String(part.project._id)+'|'+part.stage;
        const row=stageMap.get(key)??{key,project:part.project,stage:part.stage,hours:0,people:new Set(),entries:0};
        row.hours=addHours(row.hours,part.hours);row.entries+=1;
        if(e.employee) row.people.add(String(e.employee._id));
        stageMap.set(key,row);
        if(e.employee){
          const id=String(e.employee._id);
          const p=people.get(id)??newPerson(e.employee);
          p.manHours=addHours(p.manHours,part.hours);people.set(id,p);
        }
      }
    }
    // Login hours: everyone in scope (the TL's people, else people with hours).
    const ids=new Set([...(teamIds??[]),...people.keys()]);
    const dayFilter={employee:{$in:[...ids]},loginAt:{$ne:null}};
    const from=range.date||range.from, to=range.date||range.to;
    if(from||to){dayFilter.date={};if(from) dayFilter.date.$gte=String(from).slice(0,10);if(to) dayFilter.date.$lte=String(to).slice(0,10);}
    const days=ids.size?await AttendanceDay.find(dayFilter).select('employee loginAt logoutAt extraHours extraHoursStatus').populate('employee','firstName lastName empId designation department').lean():[];
    for(const d of days){
      if(!d.employee) continue;
      const id=String(d.employee._id);
      const p=people.get(id)??newPerson(d.employee);
      p.days+=1;
      if(d.logoutAt) p.loginRaw+=Math.max(0,(new Date(d.logoutAt)-new Date(d.loginAt))/3600000);
      else p.noSignOutDays+=1;
      if(['pending','approved'].includes(d.extraHoursStatus)){
        p.extraHours+=Number(d.extraHours??0);
        if(d.extraHoursStatus==='pending') p.extraPending+=1;
      }
      people.set(id,p);
    }
    const stages=[...stageMap.values()].map(r=>({...r,people:r.people.size}))
      .sort((a,b)=>String(a.project?.name??'').localeCompare(String(b.project?.name??''))||String(a.stage).localeCompare(String(b.stage)));
    // Raw login spans are summed first and rounded once.
    const peopleRows=[...people.values()].map(({loginRaw,...p})=>({...p,loginHours:Math.round(loginRaw*10)/10,extraHours:Math.round(p.extraHours*10)/10}))
      .sort((a,b)=>b.manHours-a.manHours);
    return res.json({stages,people:peopleRows,period:{from:from??null,to:to??null}});
  }catch(err){next(err);}
}
