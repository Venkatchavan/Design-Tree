// 24 Dec 2026: loads completion certificate templates from a folder. The file name (without its
// extension) is the certificate type shown to Admin. Running it again replaces the same types.
//   MONGO_URI=... UPLOAD_DIR=... node src/scripts/add-certificate-templates.js <folder> [--apply]
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDb } from '../config/db.js';
import { CertTemplate } from '../models/Certificate.js';
import { safeFilename, UPLOAD_DIR } from '../utils/storage.js';

const [folder, flag] = process.argv.slice(2);
if (!folder || (flag && flag !== '--apply')) throw new Error('Usage: add-certificate-templates.js <folder> [--apply]');
if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI explicitly. No default database is assumed.');
const files = fs.readdirSync(folder).filter((f) => /\.(docx?|pdf|xlsx?)$/i.test(f) && !f.startsWith('~$'));
try {
  await connectDb(process.env.MONGO_URI);
  for (const f of files) {
    const category = path.parse(f).name.trim();
    const old = await CertTemplate.findOne({ category }).lean();
    console.log(`${old ? 'replace' : 'add'}: ${category}`);
    if (flag !== '--apply') continue;
    const stored = `templates/${safeFilename(f)}`;
    fs.mkdirSync(path.join(UPLOAD_DIR, 'templates'), { recursive: true });
    fs.copyFileSync(path.join(folder, f), path.join(UPLOAD_DIR, stored));
    await CertTemplate.updateOne({ category }, { $set: { file: stored } }, { upsert: true });
  }
  console.log(flag === '--apply' ? `Loaded ${files.length}.` : `Dry run only: ${files.length} template(s). Add --apply to load them.`);
} finally { await mongoose.disconnect(); }
