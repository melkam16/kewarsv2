import { useNavigate } from "react-router-dom";
import {
  Paper,
  Grid,
  Card,
  CardContent,
  CircularProgress,
  Typography,
  Box,
  Divider,
} from "@mui/material";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  ArcElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js";
import { Bar } from "react-chartjs-2";
import { useState, useEffect, useContext } from "react";

import AssessmentIcon from '@mui/icons-material/Assessment';
import PublishIcon from '@mui/icons-material/Publish';
import DraftsIcon from '@mui/icons-material/Drafts';
import WarningIcon from '@mui/icons-material/Warning';

import { AuthContext } from "../contexts/AuthContext";

import API_BASE from '../../api/apiBase';

ChartJS.register(
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend
);

function Dashboard() {
  const navigate = useNavigate();
  const { token } = useContext(AuthContext);

  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    getStats();
  }, [token]);

  const getStats = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/search/reports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ resultsPerPage: 0 }),
      });
      const data = await res.json();
      setStats(data?.aggregations || null);
    } catch (err) {
      console.error("Error fetching dashboard stats:", err);
      setStats(null);
    } finally {
      setLoading(false);
    }
  };

  const handleChartClick = (field, bucket) => {
    if (!bucket) return;

    const to = bucket.to ? `&filters[0][values][0][to]=${bucket.to}` : "";
    const from = bucket.from ? `&filters[0][values][0][from]=${bucket.from}` : "";
    const value = bucket.key;

    navigate(
      `/reports?filters[0][field]=${field}${to}${from}&filters[0][values][0]=${value}&filters[0][type]=any`
    );
  };

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <CircularProgress size={60} thickness={4} sx={{ color: "#2563eb" }} />
      </Box>
    );
  }

  if (!stats) {
    return (
      <Paper sx={{ p: 6, textAlign: "center", borderRadius: 3, border: "1px solid #e5e7eb" }}>
        <Typography variant="h6" color="text.secondary">No data available or failed to load statistics.</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Please ensure the backend database has been populated and you are logged in.</Typography>
      </Paper>
    );
  }

  // Calculate dynamic stats
  const totalCount = stats?.status?.buckets?.reduce((acc, b) => acc + b.doc_count, 0) || 0;
  const publishedCount = stats?.status?.buckets?.find(b => b.key === 'published')?.doc_count || 0;
  const draftsCount = stats?.status?.buckets?.find(b => b.key === 'draft')?.doc_count || 0;
  const criticalCount = stats?.severity?.buckets?.find(b => b.key?.toLowerCase() === 'high')?.doc_count ||
                        stats?.severity?.buckets?.find(b => b.key?.toLowerCase() === 'critical')?.doc_count || 0;
  const mediumCount = stats?.severity?.buckets?.find(b => b.key?.toLowerCase() === 'medium')?.doc_count || 0;
  const unprocessedCount = stats?.status?.buckets?.find(b => b.key?.toLowerCase() === 'unprocessed')?.doc_count || 0;
  const regionCount = stats?.byRegion?.buckets?.filter(b => b.key && b.key !== 'Unknown')?.length || 0;
  const categoryCount = stats?.categories?.buckets?.filter(b => b.key && b.key !== 'Unknown')?.length || 0;
  const publicationRate = totalCount > 0 ? Math.round((publishedCount / totalCount) * 100) : 0;
  const topRegion = [...(stats?.byRegion?.buckets || [])]
    .filter(b => b.key && b.key !== 'Unknown')
    .sort((a, b) => (b.doc_count || 0) - (a.doc_count || 0))[0];
  const topCategory = [...(stats?.categories?.buckets || [])]
    .filter(b => b.key && b.key !== 'Unknown')
    .sort((a, b) => (b.doc_count || 0) - (a.doc_count || 0))[0];

  // KPI card definitions with humanitarian palette
  const kpiCards = [
    {
      label: "Total Reports",
      value: totalCount,
      subtitle: "Across all regions",
      icon: <AssessmentIcon />,
      accentColor: "#2563eb",      // Blue
      iconBg: "rgba(37, 99, 235, 0.1)",
    },
    {
      label: "Published",
      value: publishedCount,
      subtitle: "Validated and active",
      icon: <PublishIcon />,
      accentColor: "#059669",      // Emerald
      iconBg: "rgba(5, 150, 105, 0.1)",
    },
    {
      label: "Pending Drafts",
      value: draftsCount,
      subtitle: "Awaiting validation",
      icon: <DraftsIcon />,
      accentColor: "#ea580c",      // Orange
      iconBg: "rgba(234, 88, 12, 0.1)",
    },
    {
      label: "Critical Severity",
      value: criticalCount,
      subtitle: "High priority actions",
      icon: <WarningIcon />,
      accentColor: "#991b1b",      // Dark Red
      iconBg: "rgba(153, 27, 27, 0.1)",
    },
  ];

  return (
    <Box sx={{ flexGrow: 1 }}>
      {/* Header section */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="h5" sx={{ fontWeight: 800, color: "#111827", letterSpacing: "-0.02em", mb: 0.5 }}>
          Command Center
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Real-time threat assessments, incident tracking, and regional analytics.
        </Typography>
      </Box>

      {/* KPI Cards Grid – White cards with left accent borders */}
      <Grid container spacing={3} sx={{ mb: 4 }}>
        {kpiCards.map((card, idx) => (
          <Grid item xs={12} sm={6} md={3} key={idx}>
            <Card 
              sx={{ 
                bgcolor: "#ffffff",
                border: "1px solid #e5e7eb",
                borderLeft: `4px solid ${card.accentColor}`,
                boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
                position: "relative",
                overflow: "hidden",
                "&:hover": {
                  transform: "translateY(-2px)",
                  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.06)",
                }
              }}
            >
              <CardContent sx={{ p: 3, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Box>
                  <Typography variant="caption" sx={{ color: "#6b7280", fontWeight: 600, textTransform: "uppercase", fontSize: "0.72rem", letterSpacing: "0.05em" }}>
                    {card.label}
                  </Typography>
                  <Typography variant="h3" sx={{ fontWeight: 800, mt: 0.5, mb: 0.5, letterSpacing: "-0.03em", color: "#111827" }}>
                    {card.value}
                  </Typography>
                  <Typography variant="caption" sx={{ color: card.accentColor, fontWeight: 500 }}>
                    {card.subtitle}
                  </Typography>
                </Box>
                <Box sx={{ width: 48, height: 48, borderRadius: '12px', bgcolor: card.iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', color: card.accentColor }}>
                  {card.icon}
                </Box>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {/* Operational Insights */}
      <Grid container spacing={2.5} sx={{ mb: 4 }}>
        {[
          { label: "Publication Rate", value: `${publicationRate}%`, detail: `${publishedCount} of ${totalCount} reports published`, color: "#059669" },
          { label: "Unprocessed Reports", value: unprocessedCount, detail: "Reports awaiting initial review", color: "#ea580c" },
          { label: "Regional Coverage", value: regionCount, detail: topRegion ? `Highest: ${topRegion.key} (${topRegion.doc_count || 0})` : "No regional data", color: "#2563eb" },
          { label: "Incident Categories", value: categoryCount, detail: topCategory ? `Top: ${topCategory.key} (${topCategory.doc_count || 0})` : "No category data", color: "#7c3aed" },
        ].map((item) => (
          <Grid item xs={12} sm={6} md={3} key={item.label}>
            <Card sx={{ height: "100%", borderRadius: 3, border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
              <CardContent sx={{ p: 2.5 }}>
                <Typography variant="caption" sx={{ color: "#6b7280", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>
                  {item.label}
                </Typography>
                <Typography variant="h5" sx={{ mt: 0.75, mb: 0.5, fontWeight: 800, color: item.color }}>
                  {item.value}
                </Typography>
                <Typography variant="caption" sx={{ color: "#475569", lineHeight: 1.5 }}>
                  {item.detail}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      {/* Charts Section */}
      <Grid container spacing={3}>
        {/* INCIDENT DATE */}
        <Grid item xs={12} md={4}>
          <Card 
            sx={{ 
              borderRadius: 3, 
              border: "1px solid #e5e7eb", 
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
              "&:hover": {
                transform: "translateY(-2px)",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.06)",
              }
            }}
          >
            <Box sx={{ px: 3, pt: 3, pb: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700, color: "#111827" }}>
                Incident Trends
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Weekly timeline distribution
              </Typography>
            </Box>
            <Divider sx={{ mx: 3 }} />
            <CardContent sx={{ p: 3, pt: 1 }}>
              <Bar
                options={{
                  responsive: true,
                  plugins: {
                    legend: { display: false },
                  },
                  scales: {
                    y: {
                      grid: { color: "rgba(0,0,0,0.04)" },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    },
                    x: {
                      grid: { display: false },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    }
                  },
                  onClick: (evt, element) => {
                    if (!element.length) return;
                    const bucket = stats?.incidentDateTime?.buckets?.[element[0].index];
                    handleChartClick("incidentDateTime", bucket);
                  },
                }}
                data={{
                  labels: stats?.incidentDateTime?.buckets?.map((b) => b.key) || [],
                  datasets: [
                    {
                      label: "Count",
                      data: stats?.incidentDateTime?.buckets?.map((b) => b.doc_count) || [],
                      backgroundColor: "rgba(37, 99, 235, 0.7)",
                      borderColor: "#2563eb",
                      borderWidth: 1.5,
                      borderRadius: 4,
                      hoverBackgroundColor: "rgba(37, 99, 235, 0.9)",
                    },
                  ],
                }}
              />
            </CardContent>
          </Card>
        </Grid>

        {/* BY REGION */}
        <Grid item xs={12} md={4}>
          <Card 
            sx={{ 
              borderRadius: 3, 
              border: "1px solid #e5e7eb", 
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
              "&:hover": {
                transform: "translateY(-2px)",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.06)",
              }
            }}
          >
            <Box sx={{ px: 3, pt: 3, pb: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700, color: "#111827" }}>
                Reports by Region
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Geographic volume distribution
              </Typography>
            </Box>
            <Divider sx={{ mx: 3 }} />
            <CardContent sx={{ p: 3, pt: 1 }}>
              <Bar
                options={{
                  responsive: true,
                  plugins: {
                    legend: { display: false },
                  },
                  scales: {
                    y: {
                      grid: { color: "rgba(0,0,0,0.04)" },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    },
                    x: {
                      grid: { display: false },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    }
                  },
                  onClick: (evt, element) => {
                    if (!element.length) return;
                    const bucket = stats?.byRegion?.buckets?.[element[0].index];
                    handleChartClick("byRegion", bucket);
                  },
                }}
                data={{
                  labels: stats?.byRegion?.buckets?.map((b) => b.key) || [],
                  datasets: [
                    {
                      label: "Count",
                      data: stats?.byRegion?.buckets?.map((b) => b.doc_count) || [],
                      backgroundColor: "rgba(234, 88, 12, 0.7)",
                      borderColor: "#ea580c",
                      borderWidth: 1.5,
                      borderRadius: 4,
                      hoverBackgroundColor: "rgba(234, 88, 12, 0.9)",
                    },
                  ],
                }}
              />
            </CardContent>
          </Card>
        </Grid>

        {/* STATUS */}
        <Grid item xs={12} md={4}>
          <Card 
            sx={{ 
              borderRadius: 3, 
              border: "1px solid #e5e7eb", 
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
              "&:hover": {
                transform: "translateY(-2px)",
                boxShadow: "0 6px 20px rgba(0, 0, 0, 0.06)",
              }
            }}
          >
            <Box sx={{ px: 3, pt: 3, pb: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700, color: "#111827" }}>
                Reports by Status
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Workflow status distribution
              </Typography>
            </Box>
            <Divider sx={{ mx: 3 }} />
            <CardContent sx={{ p: 3, pt: 1 }}>
              <Bar
                options={{
                  responsive: true,
                  plugins: {
                    legend: { display: false },
                  },
                  scales: {
                    y: {
                      grid: { color: "rgba(0,0,0,0.04)" },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    },
                    x: {
                      grid: { display: false },
                      ticks: { color: "#6b7280", font: { family: "Inter" } }
                    }
                  },
                  onClick: (evt, element) => {
                    if (!element.length) return;
                    const bucket = stats?.status?.buckets?.[element[0].index];
                    handleChartClick("status", bucket);
                  },
                }}
                data={{
                  labels: stats?.status?.buckets?.map((b) => b.key) || [],
                  datasets: [
                    {
                      label: "Count",
                      data: stats?.status?.buckets?.map((b) => b.doc_count) || [],
                      backgroundColor: "rgba(153, 27, 27, 0.7)",
                      borderColor: "#991b1b",
                      borderWidth: 1.5,
                      borderRadius: 4,
                      hoverBackgroundColor: "rgba(153, 27, 27, 0.9)",
                    },
                  ],
                }}
              />
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Advanced Analysis */}
      <Grid container spacing={3} sx={{ mt: 0 }}>
        <Grid item xs={12} md={6}>
          <Card sx={{ borderRadius: 3, border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
            <Box sx={{ px: 3, pt: 3, pb: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700, color: "#111827" }}>Incident Categories</Typography>
              <Typography variant="caption" color="text.secondary">Top recorded incident types</Typography>
            </Box>
            <Divider sx={{ mx: 3 }} />
            <CardContent sx={{ p: 3, pt: 1 }}>
              <Bar
                options={{
                  indexAxis: "y",
                  responsive: true,
                  plugins: { legend: { display: false } },
                  scales: { x: { grid: { color: "rgba(0,0,0,0.04)" } }, y: { grid: { display: false } } },
                  onClick: (evt, element) => {
                    if (!element.length) return;
                    handleChartClick("categories", stats?.categories?.buckets?.[element[0].index]);
                  },
                }}
                data={{
                  labels: stats?.categories?.buckets?.slice(0, 8).map((b) => b.key) || [],
                  datasets: [{
                    label: "Reports",
                    data: stats?.categories?.buckets?.slice(0, 8).map((b) => b.doc_count) || [],
                    backgroundColor: "rgba(124,58,237,0.72)",
                    borderColor: "#7c3aed",
                    borderWidth: 1,
                    borderRadius: 4,
                  }],
                }}
              />
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={6}>
          <Card sx={{ borderRadius: 3, border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
            <Box sx={{ px: 3, pt: 3, pb: 1 }}>
              <Typography variant="h6" sx={{ fontWeight: 700, color: "#111827" }}>Severity Distribution</Typography>
              <Typography variant="caption" color="text.secondary">Risk concentration across active reports</Typography>
            </Box>
            <Divider sx={{ mx: 3 }} />
            <CardContent sx={{ p: 3, pt: 1 }}>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1.5, pt: 1 }}>
                {[
                  { label: "High", value: criticalCount, color: "#991b1b", bg: "rgba(153,27,27,0.08)" },
                  { label: "Medium", value: mediumCount, color: "#ea580c", bg: "rgba(234,88,12,0.08)" },
                  { label: "Low / Other", value: totalCount - criticalCount - mediumCount, color: "#2563eb", bg: "rgba(37,99,235,0.08)" },
                ].map((item) => (
                  <Box key={item.label} sx={{ p: 2, borderRadius: 2, bgcolor: item.bg, border: `1px solid ${item.color}22`, textAlign: "center" }}>
                    <Typography variant="h4" sx={{ fontWeight: 800, color: item.color }}>{item.value}</Typography>
                    <Typography variant="caption" sx={{ color: "#475569", fontWeight: 700 }}>{item.label}</Typography>
                  </Box>
                ))}
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
}

export default Dashboard;