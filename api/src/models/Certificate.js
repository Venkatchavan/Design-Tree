import { auditProjectSchema } from '../utils/projectAudit.js';
import mongoose from 'mongoose';

export const CERT_STATUSES = ['Issued', 'Requested', 'Uploaded', 'Pending'];

const certificateSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'CertRequest' },
    certType: { type: String, required: true, trim: true },
    certNo: { type: String, trim: true },
    stage: { type: String, trim: true },
    status: {
      type: String,
      enum: CERT_STATUSES,
      default: 'Issued',
      index: true,
    },
    issuedDate: { type: Date, default: Date.now },
    issuedBy: { type: String, trim: true },
    file: { type: String, trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

const templateSchema = new mongoose.Schema(
  {
    category: { type: String, required: true, trim: true, unique: true },
    file: { type: String, required: true, trim: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

const certRequestSchema = new mongoose.Schema(
  {
    linkHash: { type: String, select: false, index: true },
    linkExpiresAt: Date,
    uploadedCertificate: { type: mongoose.Schema.Types.ObjectId, ref: 'Certificate' },
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    category: { type: String, required: true, trim: true },
    clientName: { type: String, trim: true },
    clientEmail: { type: String, trim: true, lowercase: true },
    stage: { type: String, trim: true },
    scope: { type: String, trim: true },
    completionDate: { type: String, trim: true },
    remarks: { type: String, trim: true },
    status: {
      type: String,
      // Sent = "Request placed with client"; Uploaded (by the link) and Received (marked by Admin) = "Received from client".
      enum: ['Sent', 'Uploaded', 'Received', 'Closed'],
      default: 'Sent',
      index: true,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export const Certificate =
  mongoose.models.Certificate ??
  mongoose.model('Certificate', auditProjectSchema(certificateSchema));
export const CertTemplate =
  mongoose.models.CertTemplate ??
  mongoose.model('CertTemplate', auditProjectSchema(templateSchema));
export const CertRequest =
  mongoose.models.CertRequest ??
  mongoose.model('CertRequest', auditProjectSchema(certRequestSchema));
