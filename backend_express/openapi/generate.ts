import fs from 'node:fs';
import path from 'node:path';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import {
  AttendanceCorrectionSchema,
  BulkPdfSchema,
  CheckInCreateSchema,
  CheckInResolveSchema,
  CounterSchema,
  DeactivateSchema,
  DuplicateDecisionSchema,
  EventConfigSettingSchema,
  ExportRequestSchema,
  LoginSchema,
  MealAllocationsSchema,
  MealCounterAssignmentsSchema,
  MealCounterSchema,
  MealCounterUpdateSchema,
  MealExportRequestSchema,
  MealIssuanceSchema,
  MealSelectionsUpdateSchema,
  OfflineReconcileSchema,
  QrRegenerateSchema,
  QuickCheckInConfirmSchema,
  QuickCheckInLookupSchema,
  ReferenceLookupSchema,
  RefreshSchema,
  RegistrationInputSchema,
  RegistrationUpdateSchema,
  SchoolSchema,
  VolunteerCreateSchema,
  VolunteerUpdateSchema,
} from '../src/validators/schemas.js';

const registry = new OpenAPIRegistry();

registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});

const registerPost = (p: string, summary: string, bodySchema?: unknown, secured = false, tag = 'Core') => {
  registry.registerPath({
    method: 'post',
    path: p,
    summary,
    tags: [tag],
    ...(secured ? { security: [{ bearerAuth: [] }] } : {}),
    ...(bodySchema ? { request: { body: { content: { 'application/json': { schema: bodySchema as never } } } } } : {}),
    responses: { 200: { description: 'Success envelope' }, 400: { description: 'Validation error' } },
  });
};
const registerGet = (p: string, summary: string, secured = false, tag = 'Core') => {
  registry.registerPath({
    method: 'get',
    path: p,
    summary,
    tags: [tag],
    ...(secured ? { security: [{ bearerAuth: [] }] } : {}),
    responses: { 200: { description: 'Success envelope' } },
  });
};

registerGet('/health', 'API liveness and DB status', false, 'Config');
registerGet('/config/public', 'Public event dates, schools list, OTP/registration flags', false, 'Config');
registerPost('/auth/login', 'Staff sign-in via Express auth proxy (R2)', LoginSchema, false, 'Auth');
registerPost('/auth/refresh', 'Refresh access token', RefreshSchema, false, 'Auth');
registerPost('/auth/logout', 'Logout and clear cookie', undefined, false, 'Auth');
registerGet('/auth/me', 'Active staff profile & counter', true, 'Auth');

registerPost('/reference/lookup', 'Rate-limited alumni_master reference lookup', ReferenceLookupSchema, false, 'Registration');
registerPost('/registrations', 'Create event registration (Idempotency-Key recommended)', RegistrationInputSchema, false, 'Registration');
registerGet('/registrations/search', 'Search registrations by name/mobile/ID', true, 'Registration');
registerGet('/registrations/{id}/confirmation', 'Protected confirmation & QR (requires owner capability token or staff)', false, 'Registration');
registerGet('/registrations/{id}/id-card.pdf', 'Single photo-free Gujarati ID card PDF', false, 'Registration');
registry.registerPath({ method: 'patch', path: '/registrations/{id}', summary: 'Edit registration (audited)', tags: ['Registration'], security: [{ bearerAuth: [] }], request: { body: { content: { 'application/json': { schema: RegistrationUpdateSchema } } } }, responses: { 200: { description: 'Updated' } } });
registerPost('/registrations/{id}/deactivate', 'Deactivate registration with reason (Super Admin)', DeactivateSchema, true, 'Registration');
registerPost('/registrations/{id}/qr/regenerate', 'Revoke & regenerate QR credential (keeps Registration ID)', QrRegenerateSchema, true, 'Registration');
registerGet('/qr/verify/{token}', 'Non-PII public QR pass validity check', false, 'QR');

registerPost('/check-ins/resolve', 'Resolve QR token or manual ID to minimal confirm card', CheckInResolveSchema, true, 'Attendance');
registerPost('/check-ins', 'Record Day 1/2 check-in (Asia/Kolkata)', CheckInCreateSchema, true, 'Attendance');
registerGet('/admin/check-ins', 'Live attendance table', true, 'Attendance');
registerPost('/check-ins/{id}/corrections', 'Admin attendance correction with mandatory reason', AttendanceCorrectionSchema, true, 'Attendance');
registerPost('/admin/offline-reconcile', 'Reconcile numbered paper-sheet offline attendance', OfflineReconcileSchema, true, 'Attendance');

registerGet('/admin/dashboard', 'Dashboard KPIs & sync health', true, 'Admin');
registerGet('/admin/reports', 'School/year/city/overlap analytics', true, 'Admin');
registerGet('/admin/duplicates', 'Duplicate review queue', true, 'Admin');
registerPost('/admin/duplicates/{id}/decision', 'Record duplicate review decision', DuplicateDecisionSchema, true, 'Admin');
registerGet('/admin/volunteers', 'List volunteers & admins (Super Admin)', true, 'Admin');
registerPost('/admin/volunteers', 'Create volunteer/admin account', VolunteerCreateSchema, true, 'Admin');
registry.registerPath({ method: 'patch', path: '/admin/volunteers/{id}', summary: 'Update volunteer account/counter', tags: ['Admin'], security: [{ bearerAuth: [] }], request: { body: { content: { 'application/json': { schema: VolunteerUpdateSchema } } } }, responses: { 200: { description: 'Updated' } } });
registerGet('/admin/counters', 'List event counters', true, 'Admin');
registerPost('/admin/counters', 'Create event counter', CounterSchema, true, 'Admin');
registerGet('/admin/schools', 'List canonical school master', true, 'Admin');
registerPost('/admin/schools', 'Add canonical school', SchoolSchema, true, 'Admin');
registerGet('/admin/settings', 'List system settings', true, 'Admin');
registry.registerPath({ method: 'patch', path: '/admin/settings/{key}', summary: 'Update event_config or id_card_layout setting (Super Admin)', tags: ['Admin'], security: [{ bearerAuth: [] }], request: { body: { content: { 'application/json': { schema: EventConfigSettingSchema as never } } } }, responses: { 200: { description: 'Updated' }, 400: { description: 'Validation error' } } });
registerPost('/admin/id-cards/bulk-pdf', 'Generate multi-up A4 Gujarati ID cards PDF', BulkPdfSchema, true, 'Admin');
registerPost('/admin/imports/preview', 'Preview XLSX/CSV import (multipart file)', undefined, true, 'Admin');
registerGet('/admin/imports/{id}/errors.xlsx', 'Download row-level validation error report XLSX', true, 'Admin');
registerPost('/admin/imports/{id}/commit', 'Commit staged alumni import batch', undefined, true, 'Admin');
registerPost('/admin/exports', 'Generate one of 8 filtered XLSX/CSV exports', ExportRequestSchema, true, 'Admin');
registerGet('/admin/sync/jobs', 'View Excel sync queue & latest snapshot', true, 'Sync');
registerPost('/admin/sync/jobs/{id}/retry', 'Retry failed sync job', undefined, true, 'Sync');
registerPost('/admin/sync/reconcile', 'Force full 7-sheet Excel reconciliation', undefined, true, 'Sync');
registerGet('/admin/sync/master/download', 'Short-lived signed download URL for latest master workbook', true, 'Sync');
registerGet('/admin/audit', 'Immutable audit log history', true, 'Audit');
registerPost('/quick-checkin/lookup', 'Lookup registered + pre-registered Excel alumni by mobile number', QuickCheckInLookupSchema, false, 'QuickCheckIn');
registerPost('/quick-checkin/confirm', 'Promote pre-registered alumnus (if needed) and mark Day 1/2 attendance in 1 click', QuickCheckInConfirmSchema, false, 'QuickCheckIn');
registerGet('/admin/alumni', 'Browse all 1,422 pre-registered alumni_master records with promotion & attendance status', true, 'Admin');

// Meal Passes, Volunteer Allocation, Counter Issuance & Reports
registerGet('/meals/types', 'Public catalog of 6 canonical meal options and meal config copy', false, 'Meals');
registerGet('/registrations/{id}/meals', 'View attendee 6-meal selections/allocations/issuances (owner token or staff)', false, 'Meals');
registry.registerPath({ method: 'put', path: '/registrations/{id}/meals', summary: 'Save attendee 6-meal checkbox preferences (no qty)', tags: ['Meals'], request: { body: { content: { 'application/json': { schema: MealSelectionsUpdateSchema } } } }, responses: { 200: { description: 'Saved' } } });
registerPost('/meals/allocations', 'Volunteer enters pass quantities for selected meals only (desk optional)', MealAllocationsSchema, true, 'Meals');
registerGet('/meals/counters', 'List 6 meal distribution counters with assignedToMe flag', true, 'Meals');
registerPost('/admin/meal-counters', 'Create meal distribution counter (Admin / Super Admin)', MealCounterSchema, true, 'Meals');
registry.registerPath({ method: 'patch', path: '/admin/meal-counters/{id}', summary: 'Update meal distribution counter', tags: ['Meals'], security: [{ bearerAuth: [] }], request: { body: { content: { 'application/json': { schema: MealCounterUpdateSchema } } } }, responses: { 200: { description: 'Updated' } } });
registry.registerPath({ method: 'put', path: '/admin/meal-counters/{id}/assignments', summary: 'Assign volunteers to a meal counter', tags: ['Meals'], security: [{ bearerAuth: [] }], request: { body: { content: { 'application/json': { schema: MealCounterAssignmentsSchema } } } }, responses: { 200: { description: 'Updated' } } });
registerPost('/meals/issuances', 'Issue physical meal passes at assigned counter (FOR UPDATE atomic)', MealIssuanceSchema, true, 'Meals');
registerGet('/meals/issuances/history', 'Counter issuance history (volunteers see assigned counters only)', true, 'Meals');
registerGet('/admin/meals/summary', 'Six-meal summary dashboard with filters', true, 'Meals');
registerGet('/admin/meals/registrations', 'Registration-wise meal selection/allocation/issuance table', true, 'Meals');
registerGet('/admin/meals/reports', 'Counter-wise and volunteer-wise meal performance reports', true, 'Meals');
registerPost('/admin/meals/export', 'Export filtered meal reports as XLSX or CSV', MealExportRequestSchema, true, 'Meals');

const generator = new OpenApiGeneratorV31(registry.definitions);
const doc = generator.generateDocument({
  openapi: '3.1.0',
  info: {
    title: 'Amrut Mahotsav 2026 API',
    version: '1.0.0',
    description: 'Shared REST API consumed by the Flutter Android app and Next.js Website/Admin Portal.',
  },
  servers: [{ url: '/api/v1' }],
});

const outPath = path.resolve(process.cwd(), '../docs/API/openapi.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(doc, null, 2), 'utf8');
console.log(`OpenAPI 3.1 contract generated: ${outPath}`);
