import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { issueAdminToken, requireAdmin, verifyAdminPassword } from '../lib/auth.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { sanitizeVerificationStatus } from '../lib/validation.js';
import {
  addCompatibleModelToCombo,
  createBrand,
  createCombo,
  deleteBrand,
  deleteCombo,
  detectDuplicates,
  exportDatabase,
  listBrandsAdmin,
  listCombosAdmin,
  listPendingCorrections,
  mergeCombos,
  removeCompatibilityRecord,
  renameBrand,
  resolvePendingCorrection,
  updateCombo,
  verifyComboOrCompatibility,
} from '../services/adminService.js';
import { getAdminAnalyticsOverview } from '../services/analyticsService.js';
import {
  importStructuredData,
  parseFlatOrSingleCsv,
  type StructuredImportPayload,
} from '../services/importService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const adminRouter = Router();

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: 10,
  message: 'Too many login attempts. Please wait 15 minutes before trying again.',
});

adminRouter.post('/login', loginLimiter, (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!verifyAdminPassword(password)) {
    res.status(401).json({ error: 'Invalid administrator password.' });
    return;
  }
  const session = issueAdminToken();
  res.json(session);
});

adminRouter.use(requireAdmin);

adminRouter.get('/analytics', async (req, res) => {
  try {
    const days = typeof req.query.days === 'string' ? Number(req.query.days) : 14;
    res.json(await getAdminAnalyticsOverview(days));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load analytics.' });
  }
});

adminRouter.get('/combos', async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    const offset = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
    const data = await listCombosAdmin(search, limit, offset);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load combos.' });
  }
});

adminRouter.post('/combos', async (req, res) => {
  try {
    const created = await createCombo({
      comboName: req.body?.comboName ?? '',
      comboCode: req.body?.comboCode ?? '',
      description: req.body?.description ?? '',
      verificationStatus: req.body?.verificationStatus ?? 'unverified',
      source: req.body?.source ?? 'admin_manual',
    });
    res.status(201).json(created);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create combo.';
    res.status(msg.includes('Duplicate') ? 409 : 400).json({ error: msg });
  }
});

adminRouter.put('/combos/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid combo ID.' });
    return;
  }
  try {
    const updated = await updateCombo(id, {
      comboName: req.body?.comboName,
      comboCode: req.body?.comboCode,
      description: req.body?.description,
      verificationStatus: req.body?.verificationStatus,
      source: req.body?.source,
    });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update combo.' });
  }
});

adminRouter.delete('/combos/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid combo ID.' });
    return;
  }
  try {
    await deleteCombo(id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Failed to delete combo.' });
  }
});

adminRouter.post('/combos/:id/models', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid combo ID.' });
    return;
  }
  try {
    const added = await addCompatibleModelToCombo(id, {
      brandName: req.body?.brandName ?? '',
      modelName: req.body?.modelName ?? '',
      modelNumber: req.body?.modelNumber ?? '',
      aliases: req.body?.aliases ?? '',
      verificationStatus: req.body?.verificationStatus ?? 'unverified',
      source: req.body?.source ?? 'admin_manual',
    });
    res.status(201).json(added);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add model.';
    res.status(msg.includes('already linked') ? 409 : 400).json({ error: msg });
  }
});

adminRouter.delete('/compatibility/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid compatibility ID.' });
    return;
  }
  try {
    await removeCompatibilityRecord(id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Failed to remove record.' });
  }
});

adminRouter.patch('/combos/:id/verify', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid combo ID.' });
    return;
  }
  try {
    const status = sanitizeVerificationStatus(req.body?.verificationStatus);
    const updated = await verifyComboOrCompatibility('combo', id, status);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update status.' });
  }
});

adminRouter.patch('/compatibility/:id/verify', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid compatibility ID.' });
    return;
  }
  try {
    const status = sanitizeVerificationStatus(req.body?.verificationStatus);
    const updated = await verifyComboOrCompatibility('compatibility', id, status);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update status.' });
  }
});

adminRouter.get('/brands', async (_req, res) => {
  try {
    res.json(await listBrandsAdmin());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load brands.' });
  }
});

adminRouter.post('/brands', async (req, res) => {
  try {
    res.status(201).json(await createBrand(req.body?.brandName ?? ''));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create brand.' });
  }
});

adminRouter.put('/brands/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid brand ID.' });
    return;
  }
  try {
    res.json(await renameBrand(id, req.body?.brandName ?? ''));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rename brand.' });
  }
});

adminRouter.delete('/brands/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid brand ID.' });
    return;
  }
  try {
    await deleteBrand(id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete brand.' });
  }
});

adminRouter.get('/duplicates', async (_req, res) => {
  try {
    res.json(await detectDuplicates());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to check duplicates.' });
  }
});

adminRouter.post('/combos/merge', async (req, res) => {
  const sourceComboId = Number(req.body?.sourceComboId);
  const targetComboId = Number(req.body?.targetComboId);
  if (
    !Number.isInteger(sourceComboId) ||
    sourceComboId <= 0 ||
    !Number.isInteger(targetComboId) ||
    targetComboId <= 0
  ) {
    res.status(400).json({ error: 'Valid sourceComboId and targetComboId are required.' });
    return;
  }
  try {
    const result = await mergeCombos(sourceComboId, targetComboId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to merge combos.' });
  }
});

adminRouter.get('/corrections', async (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
    res.json(await listPendingCorrections(status));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load corrections.' });
  }
});

adminRouter.patch('/corrections/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid correction ID.' });
    return;
  }
  const status = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'rejected' ? 'rejected' : null;
  if (!status) {
    res.status(400).json({ error: 'Status must be "approved" or "rejected".' });
    return;
  }
  try {
    res.json(await resolvePendingCorrection(id, status));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update correction.' });
  }
});

adminRouter.post('/import', async (req, res) => {
  try {
    const format = req.body?.format;
    let payload: StructuredImportPayload;

    if (format === 'csv') {
      const kind = req.body?.csvKind || 'flat';
      const csvText = typeof req.body?.content === 'string' ? req.body.content : '';
      payload = parseFlatOrSingleCsv(kind, csvText);
    } else if (format === 'json') {
      const raw = typeof req.body?.content === 'string' ? JSON.parse(req.body.content) : req.body?.content;
      if (Array.isArray(raw)) {
        // Support array of flat items or { combo_name, combo_code, compatible_models: [...] }
        const combos: NonNullable<StructuredImportPayload['combos']> = [];
        const models: NonNullable<StructuredImportPayload['models']> = [];
        const compatibility: NonNullable<StructuredImportPayload['compatibility']> = [];
        for (const item of raw) {
          const code = String(item.combo_code || item.comboCode || item.part_code || item.combo_name || '').trim();
          const name = String(item.combo_name || item.comboName || code).trim();
          if (!code) continue;
          combos.push({
            combo_name: name,
            combo_code: code,
            description: String(item.description || ''),
            verification_status: String(item.verification_status || (item.is_verified ? 'verified' : 'unverified')),
            source: String(item.source || 'admin_json_import'),
          });
          const compatArr = Array.isArray(item.compatible_models)
            ? item.compatible_models
            : item.model_name
              ? [{ brand_name: item.brand_name || 'Other', model_name: item.model_name, model_number: item.model_number || '' }]
              : [];
          for (const m of compatArr) {
            const mName = typeof m === 'string' ? m : String(m.model_name || m.modelName || '');
            const bName = typeof m === 'string' ? String(item.brand_name || item.brand || 'Other') : String(m.brand_name || m.brandName || 'Other');
            const mNum = typeof m === 'string' ? '' : String(m.model_number || m.modelNumber || '');
            if (!mName.trim()) continue;
            models.push({ brand_name: bName, model_name: mName, model_number: mNum, aliases: '' });
            compatibility.push({
              combo_code: code,
              brand_name: bName,
              model_name: mName,
              verification_status: String(item.verification_status || (item.is_verified ? 'verified' : 'unverified')),
              source: String(item.source || 'admin_json_import'),
            });
          }
        }
        payload = { combos, models, compatibility };
      } else {
        payload = {
          combos: raw?.universal_combos || raw?.combos || [],
          models: raw?.mobile_models || raw?.models || [],
          compatibility: raw?.combo_compatibility || raw?.compatibility || [],
          sources: raw?.data_sources || raw?.sources || [],
        };
      }
    } else {
      res.status(400).json({ error: 'Format must be "csv" or "json".' });
      return;
    }

    const report = await importStructuredData(payload);
    res.json(report);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid import payload.' });
  }
});

adminRouter.get('/import-report', async (_req, res) => {
  try {
    const reportPath = path.resolve(__dirname, '../../../data/import_report.json');
    const txt = await fs.readFile(reportPath, 'utf8');
    res.json(JSON.parse(txt));
  } catch {
    res.status(404).json({ error: 'No import report generated yet.' });
  }
});

adminRouter.get('/export', async (req, res) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const exported = await exportDatabase(format);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Export failed.' });
  }
});
