import express from 'express';
import { authenticate } from '../middleware/auth.js';
import prisma from '../prisma.js';
import crypto from 'crypto';
import { put, get } from '@vercel/blob';

const router = express.Router();

const getDbId = (id) => {
    if (typeof id === 'string' && id.startsWith('rep-')) {
        return id.replace('rep-', '');
    }
    return id;
};

// -------------------------------------------------------------
// MAPPER UTILITIES: Flat DB <=> Nested Frontend JSON
// -------------------------------------------------------------
const isValidUuid = (str) => {
  if (typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
};

function hasAmharicText(text) {
  return /[\u1200-\u137F]/.test(text || "");
}

async function googleTranslate(text, sourceLanguage = "am") {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLanguage}&tl=en&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google translation returned ${res.status}`);
  const data = await res.json();
  if (!data?.[0]) return "";
  return data[0].map(segment => segment[0]).join("");
}

async function fallbackTranslate(text) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=am|en`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fallback translation returned ${res.status}`);
  const data = await res.json();
  return data?.responseData?.translatedText || "";
}

async function translateText(text) {
  if (!text?.trim()) return "";

  try {
    let translated = await googleTranslate(text, "am");

    if (!translated || (hasAmharicText(translated) && translated.trim() === text.trim())) {
      translated = await googleTranslate(text, "auto");
    }

    if (hasAmharicText(translated)) {
      translated = await fallbackTranslate(text);
    }

    return translated || text;
  } catch (err) {
    console.error("Auto-translation failed:", err);
    try {
      return await fallbackTranslate(text) || text;
    } catch (fallbackError) {
      console.error("Fallback translation failed:", fallbackError);
      return text;
    }
  }
}

function addBlobBaseUrl(url) {
  if (!url) return url;
  const prefix = process.env.BLOB_BASE_URL;
  if (prefix && !url.startsWith('http')) {
    const cleanUrl = url.startsWith('/') ? url.substring(1) : url;
    const isS3Key = cleanUrl.startsWith('public/') || 
                    cleanUrl.startsWith('protected/') || 
                    (cleanUrl.startsWith('private/') && cleanUrl.includes(':'));
    if (isS3Key) {
      return url;
    }
    const cleanPrefix = prefix.endsWith('/') ? prefix.substring(0, prefix.length - 1) : prefix;
    return `${cleanPrefix}/${cleanUrl}`;
  }
  return url;
}

function stripBlobBaseUrl(url) {
  if (!url) return url;
  // If URL starts with http, it's already a full blob URL — store as-is
  if (url.startsWith('http')) {
    return url;
  }
  return url;
}

function dbReportToFrontendReport(db) {
  if (!db) return null;
  return {
    id: db.report_id,
    reportId: db.report_id,
    revision: db.revision,
    status: db.status,
    severity: db.severity,
    title: db.title,
    description: db.description,
    titleEn: db.title_en,
    descriptionEn: db.description_en,
    notes: db.notes,
    eyewitness: db.eyewitness,
    hasMedia: db.has_media,
    latestVersion: db.latest_version,
    reportDateTime: db.report_date_time ? db.report_date_time.toISOString() : null,
    incidentDateTime: db.incident_date_time ? db.incident_date_time.toISOString() : null,
    updateTimestamp: db.update_timestamp ? db.update_timestamp.toISOString() : null,
    incidentLocation: {
      woreda: db.woreda,
      zone: db.zone,
      region: db.region,
      other: db.location_other
    },
    incidentLocationInferred: db.incident_location_inferred,
    isLocationManual: db.is_location_manual,
    incidentGps: db.latitude && db.longitude ? {
      lat: Number(db.latitude),
      lon: Number(db.longitude)
    } : null,
    gpsCalculated: db.gps_calculated,
    reporter: db.reporter_sub ? {
      name: db.reporter_name,
      sub: db.reporter_sub
    } : null,
    analyst: db.analyst_sub ? {
      name: db.analyst_name,
      sub: db.analyst_sub
    } : null,
    categories: db.categories || [],
    mediaFiles: (db.media_files || []).map(addBlobBaseUrl),
    mediaFilesMime: db.media_files_mime || []
  };
}

function frontendReportToDbReport(fe) {
  if (!fe) return null;

  let reportId = fe.reportId || fe.id;
  if (typeof reportId === 'string' && reportId.startsWith('rep-')) {
    reportId = reportId.replace('rep-', '');
  }
  if (!isValidUuid(reportId)) {
    reportId = crypto.randomUUID();
  }

  return {
    report_id: reportId,
    revision: fe.revision ? String(fe.revision) : 'draft',
    status: fe.status || 'draft',
    severity: fe.severity || null,
    title: fe.title || null,
    description: fe.description || null,
    title_en: fe.titleEn || null,
    description_en: fe.descriptionEn || null,
    notes: fe.notes || null,
    eyewitness: fe.eyewitness !== undefined ? fe.eyewitness : null,
    has_media: fe.hasMedia !== undefined ? fe.hasMedia : (fe.mediaFiles && fe.mediaFiles.length > 0),
    latest_version: fe.latestVersion ? Number(fe.latestVersion) : null,
    report_date_time: fe.reportDateTime ? new Date(fe.reportDateTime) : null,
    incident_date_time: fe.incidentDateTime ? new Date(fe.incidentDateTime) : null,
    update_timestamp: new Date(),
    woreda: fe.incidentLocation?.woreda || null,
    zone: fe.incidentLocation?.zone || null,
    region: fe.incidentLocation?.region || null,
    location_other: fe.incidentLocation?.other || null,
    is_location_manual: fe.isLocationManual !== undefined ? fe.isLocationManual : null,
    incident_location_inferred: fe.incidentLocationInferred !== undefined ? fe.incidentLocationInferred : null,
    latitude: fe.incidentGps?.lat ? parseFloat(fe.incidentGps.lat) : null,
    longitude: fe.incidentGps?.lon ? parseFloat(fe.incidentGps.lon) : null,
    gps_calculated: fe.gpsCalculated !== undefined ? fe.gpsCalculated : null,
    reporter_name: fe.reporter?.name || null,
    reporter_sub: isValidUuid(fe.reporter?.sub) ? fe.reporter.sub : null,
    analyst_name: fe.analyst?.name || null,
    analyst_sub: isValidUuid(fe.analyst?.sub) ? fe.analyst.sub : null,
    categories: fe.categories || [],
    media_files: (fe.mediaFiles || []).map(stripBlobBaseUrl),
    media_files_mime: fe.mediaFilesMime || []
  };
}

// POST /api/search/reports
router.post("/search/reports", authenticate(["analyst", "admin"]), async (req, res) => {
    const {
        page = 1,
        resultsPerPage = 10,
        filters = [],
        includeAllLocations = false,
        sortField = "",
        sortDirection = "desc",
    } = req.body;

    const offset = (page - 1) * resultsPerPage;

    try {
        // -------------------------------------------------------------
        // 1. BUILD PRISMA WHERE FILTER
        // -------------------------------------------------------------
        const where = {
            status: {
                not: 'rejected'
            }
        };
        filters.forEach((filter) => {
            if (!filter.field || !filter.values || !filter.values.length) return;

            let dbField = filter.field;
            if (dbField === "byRegion") dbField = "region";
            if (dbField === "incidentDateTime") dbField = "incident_date_time";

            if (dbField === "incident_date_time") {
                const cleanValues = filter.values.filter(v => typeof v === 'string' && v.match(/^\d{4}$/));
                const orConditions = cleanValues.map(val => {
                    const year = Number(val);
                    const startDate = new Date(Date.UTC(year, 0, 1));
                    const endDate = new Date(Date.UTC(year + 1, 0, 1));
                    return {
                        incident_date_time: {
                            gte: startDate,
                            lt: endDate
                        }
                    };
                });
                if (orConditions.length > 0) {
                    if (!where.OR) where.OR = [];
                    where.OR.push(...orConditions);
                }
                return;
            }

            if (filter.type === "any") {
                const cleanValues = filter.values.filter(v => v !== null && v !== undefined);
                if (cleanValues.length > 0) {
                    if (dbField === "categories") {
                        where[dbField] = { hasSome: cleanValues };
                    } else if (dbField === "status") {
                        const allowedValues = cleanValues.filter(v => v !== 'rejected');
                        where.status = { in: allowedValues, not: 'rejected' };
                    } else {
                        where[dbField] = { in: cleanValues };
                    }
                }
            }
        });

        // -------------------------------------------------------------
        // 2. FETCH MATCHING REVISIONS
        // -------------------------------------------------------------
        const allMatching = await prisma.reports.findMany({
            where,
            orderBy: {
                update_timestamp: 'desc'
            }
        });

        // -------------------------------------------------------------
        // 3. GROUP AND SELECT LATEST ACTIVE REVISION PER REPORT
        // -------------------------------------------------------------
        const groupedMap = new Map();
        for (const r of allMatching) {
            const existing = groupedMap.get(r.report_id);
            if (!existing) {
                groupedMap.set(r.report_id, r);
            } else {
                // Draft takes priority
                if (r.revision === 'draft') {
                    groupedMap.set(r.report_id, r);
                } else if (existing.revision !== 'draft') {
                    // Pick the most recently modified revision
                    const existingTime = new Date(existing.update_timestamp || 0).getTime();
                    const rTime = new Date(r.update_timestamp || 0).getTime();
                    if (rTime > existingTime) {
                        groupedMap.set(r.report_id, r);
                    }
                }
            }
        }

        const latestReports = Array.from(groupedMap.values());

        // Sort by update_timestamp DESC overall
        latestReports.sort((a, b) => {
            const tA = new Date(a.update_timestamp || 0).getTime();
            const tB = new Date(b.update_timestamp || 0).getTime();
            return tB - tA;
        });

        // Apply the selected catalog sort before pagination and map generation.
        latestReports.sort((a, b) => {
            let fieldA;
            let fieldB;

            if (sortField === "incident_datetime") {
                fieldA = new Date(a.incident_date_time || 0).getTime();
                fieldB = new Date(b.incident_date_time || 0).getTime();
            } else if (sortField === "created_at" || sortField === "report_date_time") {
                fieldA = new Date(a.report_date_time || a.update_timestamp || 0).getTime();
                fieldB = new Date(b.report_date_time || b.update_timestamp || 0).getTime();
            } else {
                fieldA = new Date(a.update_timestamp || 0).getTime();
                fieldB = new Date(b.update_timestamp || 0).getTime();
            }

            if (sortDirection === "asc") return fieldA - fieldB;
            return fieldB - fieldA;
        });

        const total = latestReports.length;
        const paginated = latestReports.slice(offset, offset + resultsPerPage);

        // -------------------------------------------------------------
        // 4. GENERATE FACET STATISTICS (AGGREGATIONS)
        // -------------------------------------------------------------
        const aggs = {
            incidentDateTime: {},
            byRegion: {},
            status: {},
            categories: {},
            severity: {}
        };

        latestReports.forEach((r) => {
            // Incident Year (yearly)
            if (r.incident_date_time) {
                const year = new Date(r.incident_date_time).toISOString().substring(0, 4); // "YYYY"
                aggs.incidentDateTime[year] = (aggs.incidentDateTime[year] || 0) + 1;
            }

            // Region
            const region = r.region || "Unknown";
            aggs.byRegion[region] = (aggs.byRegion[region] || 0) + 1;

            // Status
            const status = r.status || "Unknown";
            aggs.status[status] = (aggs.status[status] || 0) + 1;

            // Severity
            const severity = r.severity || "Unknown";
            aggs.severity[severity] = (aggs.severity[severity] || 0) + 1;

            // Categories (array field)
            (r.categories || []).forEach((cat) => {
                aggs.categories[cat] = (aggs.categories[cat] || 0) + 1;
            });
        });

        const toBuckets = (obj) =>
            Object.entries(obj).map(([key, count]) => ({ key, doc_count: count }));

        // Format search result items to embed the old .data property for complete frontend compatibility
        const mappedResults = paginated.map(r => {
            const mapped = dbReportToFrontendReport(r);
            return {
                ...r,
                id: r.report_id,
                data: mapped
            };
        });

        // Keep the map independent from catalog pagination.
        const mapResults = latestReports.map(r => {
            const mapped = dbReportToFrontendReport(r);
            return {
                ...r,
                id: r.report_id,
                data: mapped
            };
        });

        // -----------------------------
        // FORMAT RESPONSE
        // -----------------------------
        res.json({
            results: mappedResults,
            mapResults,
            total,
            aggregations: {
                incidentDateTime: { buckets: toBuckets(aggs.incidentDateTime) },
                byRegion: { buckets: toBuckets(aggs.byRegion) },
                status: { buckets: toBuckets(aggs.status) },
                categories: { buckets: toBuckets(aggs.categories) },
                severity: { buckets: toBuckets(aggs.severity) },
            },
        });
    } catch (err) {
        console.error("Search Error:", err);
        res.status(500).json({ message: "Error searching reports" });
    }
});

// POST /api/reports (Create Report)
router.post("/", authenticate(), async (req, res) => {
    const { report } = req.body || {};
    if (!report) return res.status(400).json({ error: "Missing report" });

    try {
        const reportId = crypto.randomUUID();
        const status = report.status || "draft";
        const isDraft = status === "draft";
        const revision = isDraft ? "draft" : "1";

        const dbData = frontendReportToDbReport({
            ...report,
            reportId,
            revision,
            status,
            latestVersion: 1,
            reportDateTime: new Date().toISOString()
        });

        if (req.user?.id) {
            const creator = await prisma.users.findUnique({
                where: { id: req.user.id },
                select: { id: true, name: true }
            });
            if (creator) {
                dbData.reporter_name = creator.name;
                dbData.reporter_sub = creator.id;
                dbData.analyst_name = creator.name;
                dbData.analyst_sub = creator.id;
            }
        }

        const newReport = await prisma.reports.create({
            data: dbData
        });

        res.status(201).json(dbReportToFrontendReport(newReport));
    } catch (err) {
        console.error("Create Report Error:", err);
        res.status(500).json({ error: "Server error creating report" });
    }
});

// GET /api/reports/media - Proxy media files from Vercel Blob to handle private blobs and inline headers
router.get("/media", async (req, res) => {
    const { url } = req.query;
    if (!url) {
        return res.status(400).json({ error: "Missing url parameter" });
    }

    if (!url.startsWith("http://") && !url.startsWith("https://")) {
        return res.status(400).json({ error: "Invalid URL: must start with http:// or https://" });
    }

    try {
        const cleanStoreId = process.env.BLOB_STORE_ID 
            ? process.env.BLOB_STORE_ID.replace('store_', '').toLowerCase() 
            : '';
        const allowedPrivate = cleanStoreId ? `${cleanStoreId}.private.blob.vercel-storage.com` : '';
        const allowedPublic = cleanStoreId ? `${cleanStoreId}.public.blob.vercel-storage.com` : '';

        const parsedUrl = new URL(url);
        const isVercelBlob = parsedUrl.hostname.endsWith('.blob.vercel-storage.com');
        const isMatchedStore = cleanStoreId 
            ? (parsedUrl.hostname === allowedPrivate || parsedUrl.hostname === allowedPublic)
            : true;

        if (!isVercelBlob || !isMatchedStore) {
            return res.status(403).json({ error: "Access denied to this media host" });
        }

        const access = parsedUrl.hostname.includes('.private.blob.vercel-storage.com') ? 'private' : 'public';

        const blobResult = await get(url, {
            access,
            token: process.env.BLOB_READ_WRITE_TOKEN
        });

        if (!blobResult || !blobResult.stream) {
            return res.status(404).json({ error: "Media not found" });
        }

        const contentType = blobResult.blob?.contentType || "application/octet-stream";
        res.setHeader("Content-Type", contentType);
        
        const isPreviewable = contentType.startsWith("image/") ||
            contentType.startsWith("video/") ||
            contentType.startsWith("audio/") ||
            contentType === "application/pdf" ||
            contentType === "text/plain";

        if (isPreviewable) {
            res.setHeader("Content-Disposition", "inline");
        } else {
            const fileName = url.split('/').pop().split('?')[0];
            res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(fileName)}"`);
        }

        const webStream = blobResult.stream;
        const { Readable } = await import('stream');
        const nodeStream = Readable.fromWeb(webStream);
        nodeStream.pipe(res);
    } catch (err) {
        console.error("Media Proxy Error:", err);
        res.status(500).json({ error: "Failed to load media file", details: err.message });
    }
});

// POST /api/reports/analytics - Internal report generation
router.post("/analytics", authenticate(), async (req, res) => {
    try {
        const { startDate, endDate, region, category, severity, status } = req.body;

        const where = {};

        if (region) {
            where.region = region;
        }
        if (severity) {
            where.severity = severity;
        }
        if (status) {
            where.status = status;
        }
        if (startDate || endDate) {
            where.incident_date_time = {};
            if (startDate) {
                where.incident_date_time.gte = new Date(startDate);
            }
            if (endDate) {
                const end = new Date(endDate);
                end.setHours(23, 59, 59, 999);
                where.incident_date_time.lte = end;
            }
        }
        if (category) {
            where.categories = { hasSome: [category] };
        }

        const allRevisions = await prisma.reports.findMany({
            where,
            orderBy: {
                update_timestamp: 'desc'
            }
        });

        // Group by report_id to get only the latest revision of each report
        const groupedMap = new Map();
        for (const r of allRevisions) {
            const existing = groupedMap.get(r.report_id);
            if (!existing) {
                groupedMap.set(r.report_id, r);
            } else {
                // Draft takes priority
                if (r.revision === 'draft') {
                    groupedMap.set(r.report_id, r);
                } else if (existing.revision !== 'draft') {
                    const existingTime = new Date(existing.update_timestamp || 0).getTime();
                    const rTime = new Date(r.update_timestamp || 0).getTime();
                    if (rTime > existingTime) {
                        groupedMap.set(r.report_id, r);
                    }
                }
            }
        }

        const latestReports = Array.from(groupedMap.values());

        // Sort by incident_date_time desc overall
        latestReports.sort((a, b) => {
            const tA = new Date(a.incident_date_time || 0).getTime();
            const tB = new Date(b.incident_date_time || 0).getTime();
            return tB - tA;
        });

        // Compute summaries
        const totalCount = latestReports.length;
        const severitySummary = { low: 0, medium: 0, high: 0 };
        const statusSummary = { draft: 0, unprocessed: 0, published: 0, rejected: 0 };
        const regionSummary = {};
        const categorySummary = {};

        latestReports.forEach(r => {
            // Severity
            const sev = r.severity?.toLowerCase() || 'low';
            if (severitySummary[sev] !== undefined) {
                severitySummary[sev]++;
            }

            // Status
            const st = r.status?.toLowerCase() || 'draft';
            if (statusSummary[st] !== undefined) {
                statusSummary[st]++;
            }

            // Region
            const reg = r.region || 'Unknown';
            regionSummary[reg] = (regionSummary[reg] || 0) + 1;

            // Categories
            (r.categories || []).forEach(cat => {
                categorySummary[cat] = (categorySummary[cat] || 0) + 1;
            });
        });

        res.json({
            summary: {
                totalCount,
                severitySummary,
                statusSummary,
                regionSummary,
                categorySummary
            },
            reports: latestReports.map(dbReportToFrontendReport)
        });
    } catch (err) {
        console.error("Internal Analytics Error:", err);
        res.status(500).json({ error: "Failed to generate analytics report" });
    }
});

// GET /api/reports/:id (Fetch Report Detail)
router.get("/:id", authenticate(), async (req, res) => {
    const { id } = req.params;
    try {
        const reportId = getDbId(id);
        
        // Find the latest non-draft revision
        const report = await prisma.reports.findFirst({
            where: {
                report_id: reportId,
                NOT: { revision: 'draft' }
            },
            orderBy: {
                update_timestamp: 'desc'
            }
        });

        let targetReport = report;
        if (!targetReport) {
            // Fallback to draft if there are no published revisions yet
            const draftReport = await prisma.reports.findFirst({
                where: {
                    report_id: reportId,
                    revision: 'draft'
                }
            });
            if (!draftReport) {
                return res.status(404).json({ error: "Report not found" });
            }
            targetReport = draftReport;
        }

        const mapped = dbReportToFrontendReport(targetReport);
        if (mapped) {
            let autoTranslated = false;
            if (!mapped.titleEn && mapped.title) {
                mapped.titleEn = await translateText(mapped.title);
                autoTranslated = true;
            }
            if (!mapped.descriptionEn && mapped.description) {
                mapped.descriptionEn = await translateText(mapped.description);
                autoTranslated = true;
            }
            if (autoTranslated) {
                mapped.autoTranslated = true;
            }
        }

        res.json({ latest: mapped });
    } catch (err) {
        console.error("Fetch Report Detail Error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

// GET /api/reports/:id/drafts
router.get("/:id/drafts", authenticate(), async (req, res) => {
    const { id } = req.params;
    try {
        const reportId = getDbId(id);
        const draft = await prisma.reports.findUnique({
            where: {
                report_id_revision: {
                    report_id: reportId,
                    revision: 'draft'
                }
            }
        });

        if (!draft) {
            return res.status(204).send();
        }

        const mapped = dbReportToFrontendReport(draft);
        if (mapped) {
            let autoTranslated = false;
            if (!mapped.titleEn && mapped.title) {
                mapped.titleEn = await translateText(mapped.title);
                autoTranslated = true;
            }
            if (!mapped.descriptionEn && mapped.description) {
                mapped.descriptionEn = await translateText(mapped.description);
                autoTranslated = true;
            }
            if (autoTranslated) {
                mapped.autoTranslated = true;
            }
        }

        res.json(mapped);
    } catch (err) {
        console.error("Fetch Draft Error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

// POST /api/reports/:id/drafts (Save Draft)
router.post("/:id/drafts", authenticate(), async (req, res) => {
    const { id } = req.params;
    const { report } = req.body || {};
    if (!report) return res.status(400).json({ error: "Missing report" });

    try {
        const reportId = getDbId(id);

        const dbData = frontendReportToDbReport({
            ...report,
            reportId,
            revision: 'draft',
            status: 'draft',
            updateTimestamp: new Date().toISOString()
        });

        const actor = req.user?.id
            ? await prisma.users.findUnique({ where: { id: req.user.id }, select: { id: true, name: true } })
            : null;

        if (actor) {
            dbData.analyst_name = actor.name;
            dbData.analyst_sub = actor.id;
        }

        const draft = await prisma.reports.upsert({
            where: {
                report_id_revision: {
                    report_id: reportId,
                    revision: 'draft'
                }
            },
            create: dbData,
            update: dbData
        });

        res.status(201).json({ message: "Draft saved", draft: dbReportToFrontendReport(draft) });
    } catch (err) {
        console.error("Save Draft Error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

// PUT /api/reports/:id (Update or Publish Report)
router.put("/:id", authenticate(), async (req, res) => {
    const { id } = req.params;
    const { report, status } = req.body || {};

    try {
        const reportId = getDbId(id);

        // Find the current latest numeric revision to know the base version
        const currentLatest = await prisma.reports.findFirst({
            where: {
                report_id: reportId,
                NOT: { revision: 'draft' }
            },
            orderBy: {
                update_timestamp: 'desc'
            }
        });

        const baseVersion = currentLatest ? Number(currentLatest.latest_version || 1) : 1;
        const newStatus = status || report?.status || currentLatest?.status || "draft";
        
        let newVersion = baseVersion;
        if (status === "published" || status === "rejected") {
            newVersion = baseVersion + 1;
        }

        const revisionStr = String(newVersion);

        const dbData = frontendReportToDbReport({
            ...(currentLatest ? dbReportToFrontendReport(currentLatest) : {}),
            ...(report || {}),
            reportId,
            revision: revisionStr,
            status: newStatus,
            latestVersion: newVersion,
            updateTimestamp: new Date().toISOString()
        });

        if (req.user?.id) {
            const actionActor = await prisma.users.findUnique({
                where: { id: req.user.id },
                select: { id: true, name: true }
            });
            if (actionActor) {
                dbData.analyst_name = actionActor.name;
                dbData.analyst_sub = actionActor.id;
            }
        }

        // Create the new revision row or update it if it somehow exists
        const updatedReport = await prisma.reports.upsert({
            where: {
                report_id_revision: {
                    report_id: reportId,
                    revision: revisionStr
                }
            },
            create: dbData,
            update: dbData
        });

        // If we published or rejected, we should delete the active working draft
        if (status === "published" || status === "rejected") {
            try {
                await prisma.reports.delete({
                    where: {
                        report_id_revision: {
                            report_id: reportId,
                            revision: 'draft'
                        }
                    }
                });
            } catch (e) {
                // Ignore if no draft existed
            }
        }

        // Also update the latest_version field on all older revisions of this report
        await prisma.reports.updateMany({
            where: { report_id: reportId },
            data: { latest_version: newVersion }
        });

        res.json(dbReportToFrontendReport(updatedReport));
    } catch (err) {
        console.error("Update Report Error:", err);
        res.status(500).json({ error: "Server error" });
    }
});

// DELETE /api/reports/:id
router.delete("/:id", authenticate(['admin']), async (req, res) => {
    const { id } = req.params;
    try {
        const reportId = getDbId(id);
        await prisma.reports.deleteMany({
            where: {
                report_id: reportId
            }
        });
        res.json({ message: "Report deleted successfully" });
    } catch (err) {
        console.error("Delete Report Error:", err);
        res.status(500).json({ error: "Server error deleting report" });
    }
});

// POST /api/reports/digitize (Digitize reports from Word or PDF)
router.post("/digitize", authenticate(), express.raw({ type: '*/*', limit: '20mb' }), async (req, res) => {
    try {
        const filename = decodeURIComponent(req.headers['x-file-name'] || 'file');
        const extension = filename.split('.').pop().toLowerCase();
        
        const fileBuffer = req.body;
        if (!fileBuffer || fileBuffer.length === 0) {
            return res.status(400).json({ error: "Empty file body" });
        }

        console.log(`Digitizing file ${filename} (ext: ${extension})...`);

        let extractedText = "";
        if (extension === 'docx') {
            const mammoth = (await import('mammoth')).default;
            const result = await mammoth.extractRawText({ buffer: fileBuffer });
            extractedText = result.value;
        } else if (extension === 'pdf') {
            const pdfParse = (await import('pdf-parse')).default;
            const data = await pdfParse(fileBuffer);
            extractedText = data.text;
        } else {
            return res.status(400).json({ error: "Unsupported file type. Please upload a .docx or .pdf file." });
        }

        if (!extractedText || extractedText.trim().length === 0) {
            return res.status(400).json({ error: "No text could be extracted from the file." });
        }

        let reportsList = [];
        const apiKey = process.env.GEMINI_API_KEY;

        if (apiKey) {
            console.log("Using Gemini API for report extraction & categorization...");
            try {
                const prompt = `You are an AI assistant designed to process early warning reports from text extracted from documents.
Below is the text extracted from a document that contains one or multiple warning reports.
Analyze the text and extract all warning reports. For each report, output a structured JSON object.

System Categories list:
The available system category IDs are:
- "እስራት" (Arrest)
- "አፈና" (Kidnapping)
- "ድብደባ" (Attack)
- "ግድያ" (Killing)
- "ስርቆት" (Burglary)
- "ዘረፋ" (Robbery)
- "ውድመት" (Vandalism)
- "ቅድመ ክስተት" (Pre-event)

Map the report categories to one or more of these EXACT system category IDs. Do not make up categories.

Allowed Severities: "low", "medium", "high".

For each report, extract:
- title: A concise descriptive title in Amharic (or English if the source is English).
- description: A detailed description of the incident/event in Amharic (or English).
- titleEn: English translation of the title.
- descriptionEn: English translation of the description.
- severity: "low", "medium", or "high".
- categories: An array of matched category IDs from the allowed list (e.g. ["እስራት", "ድብደባ"]).
- incidentLocation: An object containing:
  - region: Region name in Ethiopia (e.g. "Addis Ababa", "Tigray", "Somali", "Amhara", "Oromia", "Afar", "Benishangul-Gumuz", "Sidama", "SNNPR", "Gambela", "Harari"). Match to standard English region names.
  - zone: Zone name.
  - woreda: Woreda name.
  - other: Any other descriptive location details.
- incidentDateTime: An ISO 8601 date-time string (infer from text if a date/time is mentioned, otherwise use the current time).
- eyewitness: A boolean indicating if the report is based on eyewitness account.
- notes: Any analyst notes or additional observations.

Output the result as a raw JSON array of objects. Do not wrap it in markdown code blocks like \`\`\`json. The output must be valid JSON only.

Extracted Text:
${extractedText}`;

                const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: {
                            responseMimeType: "application/json"
                        }
                    })
                });

                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(`Gemini API error: ${errText}`);
                }

                const resJson = await response.json();
                const textOutput = resJson.candidates[0].content.parts[0].text;
                const parsed = JSON.parse(textOutput);

                if (Array.isArray(parsed)) {
                    reportsList = parsed;
                } else if (parsed.reports && Array.isArray(parsed.reports)) {
                    reportsList = parsed.reports;
                } else if (typeof parsed === 'object') {
                    reportsList = [parsed];
                }
            } catch (geminiError) {
                console.error("Gemini processing failed, falling back to rule-based parser:", geminiError);
                reportsList = fallbackParser(extractedText);
            }
        } else {
            console.log("No GEMINI_API_KEY found, using rule-based fallback parser...");
            reportsList = fallbackParser(extractedText);
        }

        res.json({ reports: reportsList });
    } catch (err) {
        console.error("Digitization Error:", err);
        res.status(500).json({ error: "Failed to digitize document", details: err.message });
    }
});

// Helper rule-based fallback parser
function fallbackParser(text) {
    let blocks = text.split(/(?=Report \d+:|Incident \d+:|Warning \d+:|\bReport\b|\bIncident\b)/gi);
    if (blocks.length <= 1) {
        blocks = text.split(/\n\s*\n/);
    }

    const reportsList = [];

    for (let block of blocks) {
        const cleanBlock = block.trim();
        if (!cleanBlock || cleanBlock.length < 20) continue;

        const lines = cleanBlock.split('\n').map(l => l.trim()).filter(Boolean);
        if (!lines.length) continue;

        let title = lines[0];
        if (title.length > 100) {
            title = title.substring(0, 100) + '...';
        }

        const description = lines.slice(1).join('\n');

        let severity = 'low';
        const lowerText = cleanBlock.toLowerCase();
        if (lowerText.includes('high') || lowerText.includes('critical') || lowerText.includes('urgent') || lowerText.includes('ከፍተኛ')) {
            severity = 'high';
        } else if (lowerText.includes('medium') || lowerText.includes('moderate') || lowerText.includes('መካከለኛ')) {
            severity = 'medium';
        }

        const matchedCategories = [];
        const catKeywords = {
            "እስራት": ['arrest', 'detain', 'police', 'jail', 'እስራት', 'እስር', 'ታሰረ', 'የቁጥጥር'],
            "አፈና": ['kidnap', 'abduct', 'hostage', 'አፈና', 'ታፈነ', 'መታፈን'],
            "ድብደባ": ['attack', 'assault', 'beat', 'strike', 'clash', 'ድብደባ', 'ተደበደበ', 'ግጭት'],
            "ግድያ": ['kill', 'murder', 'death', 'dead', 'casualty', 'ግድያ', 'ሞተ', 'ተገደለ'],
            "ስርቆት": ['theft', 'steal', 'burglary', 'stolen', 'ስርቆት', 'ሌባ', 'ተሰረቀ'],
            "ዘረፋ": ['robbery', 'loot', 'plunder', 'ዘረፋ', 'ተዘረፈ'],
            "ውድመት": ['destroy', 'damage', 'vandal', 'burn', 'wreck', 'ውድመት', 'ተቃጠለ', 'ፈረሰ'],
            "ቅድመ ክስተት": ['warn', 'pre-event', 'forecast', 'threat', 'ቅድመ', 'ማስጠንቀቂያ', 'ምልክት']
        };

        for (const [catId, keywords] of Object.entries(catKeywords)) {
            if (keywords.some(kw => lowerText.includes(kw))) {
                matchedCategories.push(catId);
            }
        }

        let region = '';
        const regions = ["Addis Ababa", "Tigray", "Somali", "Amhara", "Oromia", "Afar", "Benishangul-Gumuz", "Sidama", "Gambela", "Harari", "SNNPR"];
        for (const reg of regions) {
            if (lowerText.includes(reg.toLowerCase())) {
                region = reg;
                break;
            }
        }

        reportsList.push({
            title,
            description,
            titleEn: '',
            descriptionEn: '',
            severity,
            categories: matchedCategories,
            incidentLocation: {
                region,
                zone: '',
                woreda: '',
                other: ''
            },
            incidentDateTime: new Date().toISOString(),
            eyewitness: false,
            notes: 'Extracted via fallback parser.'
        });
    }

    return reportsList;
}

// POST /api/reports/upload (Upload file to Vercel Blob)
router.post("/upload", authenticate(), express.raw({ type: '*/*', limit: '20mb' }), async (req, res) => {
    try {
        const mimeType = req.headers['content-type'] || 'application/octet-stream';
        const filename = decodeURIComponent(req.headers['x-file-name'] || 'file');
        
        const fileBuffer = req.body;
        if (!fileBuffer || fileBuffer.length === 0) {
            return res.status(400).json({ error: "Empty file body" });
        }

        const uniqueFilename = `private/${Date.now()}-${filename}`;
        
        console.log(`Uploading ${filename} to Vercel Blob as ${uniqueFilename}...`);
        
        const blob = await put(uniqueFilename, fileBuffer, {
            access: 'private',
            contentType: mimeType,
            token: process.env.BLOB_READ_WRITE_TOKEN
        });

        console.log(`Uploaded successfully. URL: ${blob.url}`);

        res.json({ url: blob.url });
    } catch (err) {
        console.error("Vercel Blob Upload Error:", err);
        res.status(500).json({ error: "File upload failed", details: err.message });
    }
});

// POST /api/reports/translate - Translate Amharic report text to English
router.post("/translate", authenticate(), async (req, res) => {
    const { title = "", description = "" } = req.body || {};

    if (!title.trim() && !description.trim()) {
        return res.status(400).json({ error: "Missing Amharic title or description" });
    }

    try {
        const [titleEn, descriptionEn] = await Promise.all([
            translateText(title),
            translateText(description)
        ]);
        res.json({ titleEn, descriptionEn });
    } catch (err) {
        console.error("Translate Report Error:", err);
        res.status(500).json({ error: "Failed to translate report" });
    }
});

export default router;