// 19 Dec 2026: S10 rename legacy meeting type/conductor spelling to Architect.
//   node src/scripts/rename-meeting-type-architect.js [--dry-run | --apply]
import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { connectDb } from '../config/db.js';
import { Meeting } from '../models/Meeting.js';

const apply = process.argv.includes('--apply');
if (process.argv.slice(2).some((a) => !['--apply', '--dry-run'].includes(a))) throw new Error('Use --dry-run (default) or --apply.');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');

try {
  await connectDb(config.mongoUri);
  const typeCount = await Meeting.countDocuments({ type: 'DesignTree / Arictech' });
  const conductedCount = await Meeting.countDocuments({ conductedBy: 'Arictech' });
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', plan: { type: typeCount, conductedBy: conductedCount } }, null, 2));
  if (apply) {
    const typeRes = await Meeting.updateMany({ type: 'DesignTree / Arictech' }, { $set: { type: 'DesignTree / Architect' } });
    const conductedRes = await Meeting.updateMany({ conductedBy: 'Arictech' }, { $set: { conductedBy: 'Architect' } });
    console.log(`Applied. type rows updated: ${typeRes.modifiedCount}, conductedBy rows updated: ${conductedRes.modifiedCount}.`);
  } else {
    console.log('Dry-run only — nothing written. Re-run with --apply to rename.');
  }
} finally { await mongoose.disconnect(); }
