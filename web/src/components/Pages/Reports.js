// src/components/Pages/Reports.js
import React, { useContext, useState } from "react";
import {
  Paper,
  Box,
  Button,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Grid,
  Card,
  CardContent,
  Stack,
  Menu,
  ListItemIcon,
  ListItemText,
} from "@mui/material";
import {
  Add as AddIcon,
  DownloadOutlined as DownloadIcon,
  DescriptionOutlined as ReportIcon,
  WarningAmberOutlined as WarningIcon,
  LocalFireDepartmentOutlined as MediumIcon,
  DraftsOutlined as DraftIcon,
  TableChartOutlined as CsvIcon,
  DataObjectOutlined as JsonIcon,
  ArrowDropDown as ArrowDropDownIcon,
  TuneOutlined as TuneIcon,
  ArchiveOutlined as ArchiveIcon,
} from "@mui/icons-material";
import { useNavigate } from "react-router-dom";

import withProtectedRoute from "../common/ProtectedRoute";
import { AuthContext } from "../contexts/AuthContext";
import config from "../../config";

import buildState from "../../search/buildState";
import SearchResults from "../search/SearchResults";

import {
  SearchProvider,
  SearchBox,
  Facet,
  Sorting,
  WithSearch,
  ErrorBoundary,
  PagingInfo,
  ResultsPerPage,
  Paging,
} from "@elastic/react-search-ui";
import { Layout, MultiCheckboxFacet } from "@elastic/react-search-ui-views";

import "./Reports.css";

import API_BASE from '../../api/apiBase';

const sortOptions = [
  { name: "Relevance", value: "", direction: "" },
  { name: "Incident Date Oldest 1st", value: "incident_datetime", direction: "asc" },
  { name: "Incident Date Newest 1st", value: "incident_datetime", direction: "desc" },
  { name: "Report Date Oldest 1st", value: "created_at", direction: "asc" },
  { name: "Report Date Newest 1st", value: "created_at", direction: "desc" },
];

function Reports() {
  const { token, userRoles } = useContext(AuthContext);
  const navigate = useNavigate();

  const [reportStats, setReportStats] = useState({ total: 0, critical: 0, medium: 0, pending: 0 });
  const [exportAnchorEl, setExportAnchorEl] = useState(null);
  const [reportsViewTab, setReportsViewTab] = useState(0);
  const [exportRecords, setExportRecords] = useState([]);
  const [allMapResults, setAllMapResults] = useState([]);

  const mapFilters = (searchState) => {
    if (!searchState.filters) return [];
    return searchState.filters.map((f) => ({
      field: f.field,
      values: f.values.map((v) => (v && typeof v === "object" && "value" in v ? v.value : v)),
      type: "any",
    }));
  };

  const formatFacets = (aggregations) => {
    if (!aggregations) return {};
    const facets = {};

    const fields = ["byRegion", "categories", "status", "severity", "incidentDateTime"];
    fields.forEach((field) => {
      if (aggregations[field] && aggregations[field].buckets) {
        facets[field] = [
          {
            field: field,
            type: "value",
            data: aggregations[field].buckets.map((b) => ({
              value: b.key || "Unknown",
              count: b.doc_count || 0,
            })),
          },
        ];
      } else {
        facets[field] = [
          {
            field: field,
            type: "value",
            data: [],
          },
        ];
      }
    });

    return facets;
  };

  const getReports = async (searchState) => {
    try {
      const response = await fetch(`${API_BASE}/search/reports`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          page: searchState.current || 1,
          resultsPerPage: searchState.resultsPerPage || 10,
          filters: mapFilters(searchState),
          sortField: searchState.sortField,
          sortDirection: searchState.sortDirection,
          includeAllLocations: true,
        }),
      });

      const result = await response.json();
      if (!result || !result.results) {
        throw new Error(result?.error || result?.message || "Failed to search reports");
      }

      const mapSearchRecord = (r) => {
        const data = r.data || {};
        return {
          id: { raw: r.id },
          reportId: { raw: `rep-${r.id}` },
          title: { raw: data.title || r.title || `Report ${r.id}` },
          description: { raw: data.description || r.description || "" },
          status: { raw: r.status || data.status || "unprocessed" },
          severity: { raw: r.severity || data.severity || "low" },
          categories: { raw: r.categories || data.categories || [] },
          incidentLocation: {
            raw: {
              region: r.region || data.incidentLocation?.region || r.incidentLocation?.region || "",
              zone: r.zone || data.incidentLocation?.zone || r.incidentLocation?.zone || "",
              woreda: r.woreda || data.incidentLocation?.woreda || r.incidentLocation?.woreda || "",
              other: data.incidentLocation?.other || r.incidentLocation?.other || "",
            },
          },
          incidentDateTime: {
            raw: r.incident_datetime
              ? new Date(r.incident_datetime).toISOString()
              : data.incidentDateTime || r.incidentDateTime || new Date().toISOString(),
          },
          reportDateTime: {
            raw: r.report_date_time
              ? new Date(r.report_date_time).toISOString()
              : data.reportDateTime || r.reportDateTime || null,
          },
          incidentGps: { raw: data.incidentGps || r.incidentGps || null },
          hasMedia: { raw: (data.mediaFiles && data.mediaFiles.length > 0) || false },
          combinedReport: { raw: data.combinedReport || false },
          sourceReports: { raw: data.sourceReports || [] },
        };
      };

      const sortRecords = (records) => {
        const field = searchState.sortField;
        const direction = searchState.sortDirection || "desc";
        if (!field) return records;

        return [...records].sort((a, b) => {
          const dateA = field === "incident_datetime"
            ? new Date(a.incidentDateTime?.raw || 0).getTime()
            : new Date(a.reportDateTime?.raw || a.incidentDateTime?.raw || 0).getTime();
          const dateB = field === "incident_datetime"
            ? new Date(b.incidentDateTime?.raw || 0).getTime()
            : new Date(b.reportDateTime?.raw || b.incidentDateTime?.raw || 0).getTime();
          return direction === "asc" ? dateA - dateB : dateB - dateA;
        });
      };

      const mappedResults = sortRecords(result.results.map(mapSearchRecord));

      let completeMapRecords = [];
      try {
        const mapResponse = await fetch(`${API_BASE}/search/reports`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            page: 1,
            resultsPerPage: 100000,
            filters: mapFilters(searchState),
            sortField: searchState.sortField,
            sortDirection: searchState.sortDirection,
            includeAllLocations: true,
          }),
        });
        const mapData = await mapResponse.json();
        completeMapRecords = mapData.mapResults || mapData.results || [];
      } catch (mapError) {
        console.error("Unable to load all incident map locations:", mapError);
        completeMapRecords = result.mapResults || [];
      }

      setAllMapResults(sortRecords(completeMapRecords.map(mapSearchRecord)));

      const getFacetCount = (field, value) => (
        (result.aggregations?.[field]?.buckets || [])
          .filter((bucket) => String(bucket.key).toLowerCase() === value)
          .reduce((sum, bucket) => sum + (bucket.doc_count || 0), 0)
      );

      setReportStats({
        total: result.total || 0,
        critical: getFacetCount("severity", "high") + getFacetCount("severity", "critical"),
        medium: getFacetCount("severity", "medium"),
        pending: getFacetCount("status", "draft") + getFacetCount("status", "unprocessed")
      });

      setExportRecords(result.results || []);

      return {
        results: mappedResults,
        totalResults: result.total,
        totalPages: Math.ceil(result.total / (searchState.resultsPerPage || 10)),
        facets: formatFacets(result.aggregations),
      };
    } catch (err) {
      console.error("Search error:", err);
      return {
        results: [],
        totalResults: 0,
        totalPages: 0,
        facets: {},
      };
    }
  };

  const configurationOptions = {
    trackUrlState: true,
    alwaysSearchOnInitialLoad: true,
    onSearch: async (searchState) => getReports(searchState),
  };

  const downloadFile = (content, filename, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const headers = ["ID", "Title", "Region", "Zone", "Woreda", "Severity", "Status", "Incident Date"];
    const rows = exportRecords.map((record) => {
      const data = record.data || {};
      return [
        record.id || "",
        data.title || record.title || "",
        record.region || data.incidentLocation?.region || "",
        record.zone || data.incidentLocation?.zone || "",
        record.woreda || data.incidentLocation?.woreda || "",
        record.severity || data.severity || "",
        record.status || data.status || "",
        record.incident_datetime || data.incidentDateTime || "",
      ].map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",");
    });
    downloadFile([headers.join(","), ...rows].join("\n"), `KEWARS_Reports_${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8");
    setExportAnchorEl(null);
  };

  const exportJson = () => {
    downloadFile(JSON.stringify(exportRecords, null, 2), `KEWARS_Reports_${new Date().toISOString().slice(0, 10)}.json`, "application/json;charset=utf-8");
    setExportAnchorEl(null);
  };

  return (
    <Paper className="reports" sx={{ p: 3, bgcolor: "#fff", border: "1px solid #e5e7eb", borderRadius: "12px" }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2.5 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 800, color: "#111827", letterSpacing: "-0.02em" }}>Reports</Typography>
          <Typography variant="body2" color="text.secondary">Early warning incident tracking and catalog</Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => navigate("/reports/create")}
            sx={{ borderRadius: "8px", fontWeight: 700, bgcolor: "#2563eb", "&:hover": { bgcolor: "#1d4ed8" } }}
          >Create Report</Button>
          <Button
            variant="outlined"
            startIcon={<DownloadIcon />}
            endIcon={<ArrowDropDownIcon />}
            onClick={(event) => setExportAnchorEl(event.currentTarget)}
            sx={{ borderRadius: "8px", fontWeight: 700, color: "#374151", borderColor: "#d1d5db", bgcolor: "#fff" }}
          >Export Reports</Button>
        </Stack>
      </Box>

      <Menu anchorEl={exportAnchorEl} open={Boolean(exportAnchorEl)} onClose={() => setExportAnchorEl(null)}>
        <MenuItem onClick={exportCsv} disabled={exportRecords.length === 0}><ListItemIcon><CsvIcon fontSize="small" /></ListItemIcon><ListItemText>CSV Export</ListItemText></MenuItem>
        <MenuItem onClick={exportJson} disabled={exportRecords.length === 0}><ListItemIcon><JsonIcon fontSize="small" /></ListItemIcon><ListItemText>JSON Export</ListItemText></MenuItem>
      </Menu>

      <Grid container spacing={2} sx={{ mb: 2.5 }}>
        {[
          { label: "Total Reports", value: reportStats.total, icon: <ReportIcon />, color: "#2563eb", bg: "#eff6ff" },
          { label: "Critical / High Severity", value: reportStats.critical, icon: <WarningIcon />, color: "#991b1b", bg: "#fef2f2" },
          { label: "Medium Severity", value: reportStats.medium, icon: <MediumIcon />, color: "#d97706", bg: "#fffbeb" },
          { label: "Pending / Drafts", value: reportStats.pending, icon: <DraftIcon />, color: "#4f46e5", bg: "#eef2ff" },
        ].map((card) => (
          <Grid item xs={12} sm={6} lg={3} key={card.label}>
            <Card elevation={0} sx={{ border: "1px solid #e5e7eb", borderRadius: "10px", height: "100%" }}>
              <CardContent sx={{ py: 2.25, px: 2.5, "&:last-child": { pb: 2.25 } }}>
                <Stack direction="row" alignItems="center" spacing={1.5}>
                  <Box sx={{ width: 38, height: 38, borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", bgcolor: card.bg, color: card.color }}>{card.icon}</Box>
                  <Box>
                    <Typography variant="caption" sx={{ color: "#6b7280", fontWeight: 600 }}>{card.label}</Typography>
                    <Typography variant="h6" sx={{ color: "#111827", fontWeight: 800, lineHeight: 1.1 }}>{card.value}</Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <SearchProvider config={configurationOptions}>
        <WithSearch mapContextToProps={({ 
          wasSearched, 
          results, 
          filters, 
          setFilter, 
          removeFilter, 
          facets,
          sortField,
          sortDirection,
          setSort
        }) => ({ 
          wasSearched, 
          results, 
          filters, 
          setFilter, 
          removeFilter, 
          facets,
          sortField,
          sortDirection,
          setSort
        })}>
          {({ 
            wasSearched, 
            results, 
            filters, 
            setFilter, 
            removeFilter, 
            facets,
            sortField,
            sortDirection,
            setSort
          }) => {
            const getActiveValue = (field) => {
              const filter = filters ? filters.find(f => f.field === field) : null;
              return filter && filter.values && filter.values.length > 0 ? filter.values[0] : "";
            };

            const handleChange = (field, value) => {
              if (value === "") {
                removeFilter(field);
              } else {
                setFilter(field, value, "any");
              }
            };

            const getSortValue = () => {
              if (!sortField) return "";
              return `${sortField}|||${sortDirection}`;
            };

            const handleSortChange = (value) => {
              if (!value) {
                setSort("", "");
              } else {
                const [field, direction] = value.split("|||");
                setSort(field, direction);
              }
            };

            return (
              <div className="search">
                <ErrorBoundary>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 3, width: "100%" }}>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ width: "100%" }}>
                      <Box sx={{ flex: 1 }}><SearchBox /></Box>
                      <Button
                        variant="outlined"
                        startIcon={<TuneIcon />}
                        sx={{ height: 42, borderRadius: "8px", borderColor: "#d1d5db", color: "#374151", textTransform: "none", fontWeight: 700, whiteSpace: "nowrap" }}
                      >Advanced</Button>
                    </Stack>

                    {wasSearched && (
                      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", mt: -1 }}>
                        
                        {/* Region Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 150, bgcolor: "#ffffff" }}>
                          <InputLabel id="region-filter-label">Region</InputLabel>
                          <Select
                            labelId="region-filter-label"
                            id="region-filter"
                            value={getActiveValue("byRegion")}
                            label="Region"
                            onChange={(e) => handleChange("byRegion", e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            <MenuItem value=""><em>All Regions</em></MenuItem>
                            {(facets?.byRegion?.[0]?.data || []).map((opt) => (
                              <MenuItem key={opt.value} value={opt.value}>
                                {config.locations[opt.value]?.label.en || opt.value} ({opt.count})
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>

                        {/* Year Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 120, bgcolor: "#ffffff" }}>
                          <InputLabel id="year-filter-label">Year</InputLabel>
                          <Select
                            labelId="year-filter-label"
                            id="year-filter"
                            value={getActiveValue("incidentDateTime")}
                            label="Year"
                            onChange={(e) => handleChange("incidentDateTime", e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            <MenuItem value=""><em>All Years</em></MenuItem>
                            {(facets?.incidentDateTime?.[0]?.data || []).map((opt) => (
                              <MenuItem key={opt.value} value={opt.value}>
                                {opt.value} ({opt.count})
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>

                        {/* Category Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 150, bgcolor: "#ffffff" }}>
                          <InputLabel id="category-filter-label">Category</InputLabel>
                          <Select
                            labelId="category-filter-label"
                            id="category-filter"
                            value={getActiveValue("categories")}
                            label="Category"
                            onChange={(e) => handleChange("categories", e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            <MenuItem value=""><em>All Categories</em></MenuItem>
                            {(facets?.categories?.[0]?.data || []).map((opt) => (
                              <MenuItem key={opt.value} value={opt.value}>
                                {config.categories[opt.value]?.label.en || opt.value} ({opt.count})
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>

                        {/* Severity Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 130, bgcolor: "#ffffff" }}>
                          <InputLabel id="severity-filter-label">Severity</InputLabel>
                          <Select
                            labelId="severity-filter-label"
                            id="severity-filter"
                            value={getActiveValue("severity")}
                            label="Severity"
                            onChange={(e) => handleChange("severity", e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            <MenuItem value=""><em>All Severities</em></MenuItem>
                            {(facets?.severity?.[0]?.data || []).map((opt) => (
                              <MenuItem key={opt.value} value={opt.value}>
                                {opt.value.charAt(0).toUpperCase() + opt.value.slice(1)} ({opt.count})
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>

                        {/* Status Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 130, bgcolor: "#ffffff" }}>
                          <InputLabel id="status-filter-label">Status</InputLabel>
                          <Select
                            labelId="status-filter-label"
                            id="status-filter"
                            value={getActiveValue("status")}
                            label="Status"
                            onChange={(e) => handleChange("status", e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            <MenuItem value=""><em>All Statuses</em></MenuItem>
                            {(facets?.status?.[0]?.data || [])
                              .filter((opt) => opt.value !== 'rejected')
                              .map((opt) => (
                                <MenuItem key={opt.value} value={opt.value}>
                                  {opt.value.charAt(0).toUpperCase() + opt.value.slice(1)} ({opt.count})
                                </MenuItem>
                              ))}
                          </Select>
                        </FormControl>

                        {/* Sorting Dropdown */}
                        <FormControl size="small" sx={{ minWidth: 200, bgcolor: "#ffffff", ml: "auto" }}>
                          <InputLabel id="sort-filter-label">Sort By</InputLabel>
                          <Select
                            labelId="sort-filter-label"
                            id="sort-filter"
                            value={getSortValue()}
                            label="Sort By"
                            onChange={(e) => handleSortChange(e.target.value)}
                            sx={{ borderRadius: "8px" }}
                          >
                            {sortOptions.map((opt) => {
                              const val = opt.value ? `${opt.value}|||${opt.direction}` : "";
                              return (
                                <MenuItem key={val} value={val}>
                                  {opt.name}
                                </MenuItem>
                              );
                            })}
                          </Select>
                        </FormControl>

                        {/* Clear Filters Button */}
                        {filters && filters.length > 0 && (
                          <Button
                            variant="text"
                            color="error"
                            size="small"
                            onClick={() => {
                              filters.forEach((f) => removeFilter(f.field));
                            }}
                            sx={{ fontWeight: 700, textTransform: "none" }}
                          >
                            Clear
                          </Button>
                        )}

                      </Box>
                    )}

                    {/* Pagination Header (PagingInfo, ResultsPerPage) */}
                    {wasSearched && reportsViewTab === 0 && (
                      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mt: 1 }}>
                        <PagingInfo />
                        <ResultsPerPage options={[10, 20, 50]} />
                      </Box>
                    )}

                    <Box sx={{ width: "100%", mt: 1 }}>
                      <SearchResults
                        results={results}
                        mapResults={allMapResults}
                        token={token}
                        userRoles={userRoles}
                        onViewChange={setReportsViewTab}
                      />
                    </Box>

                    {wasSearched && reportsViewTab === 0 && (
                      <Box sx={{ display: "flex", justifyContent: "center", mt: 3 }}>
                        <Paging />
                      </Box>
                    )}
                  </Box>
                </ErrorBoundary>
              </div>
            );
          }}
        </WithSearch>
      </SearchProvider>
    </Paper>
  );
}

// Wrap with role protection
export default function WrappedReports() {
  const { userRoles } = useContext(AuthContext);

  // Only 'analyst' and 'admin' can access Reports
  const ProtectedReports = withProtectedRoute(Reports);

  return <ProtectedReports userRoles={userRoles} pathRoles="analyst,admin" />;
}