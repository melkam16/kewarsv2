import React, { useContext, useEffect, useState } from "react";
import {
  Avatar,
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import HistoryIcon from "@mui/icons-material/History";

import { AuthContext } from "../contexts/AuthContext";
import API_BASE from "../../api/apiBase";

function ActivityLog() {
  const { token, user } = useContext(AuthContext);
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadActivities = async () => {
      setLoading(true);
      try {
        const response = await fetch(`${API_BASE}/search/reports`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ page: 1, resultsPerPage: 50 }),
        });
        const data = await response.json();

        const mapped = (data.results || []).map((record) => {
          const report = record.data || {};
          const status = String(record.status || report.status || "draft").toLowerCase();
          const title = report.title || record.title || `Report ${record.id}`;
          const actor = report.analyst?.name || user?.name || report.reporter?.name || "System";
          const action = status === "published"
            ? "Published report"
            : status === "rejected"
            ? "Rejected report"
            : status === "draft"
            ? "Updated draft"
            : "Updated report";

          return {
            id: `${record.id}-${record.revision || status}`,
            actor,
            action,
            title,
            status,
            timestamp: report.updateTimestamp || record.update_timestamp || record.report_date_time || null,
          };
        });

        setActivities(mapped);
      } catch (error) {
        console.error("Unable to load activity log:", error);
        setActivities([]);
      } finally {
        setLoading(false);
      }
    };

    if (token) loadActivities();
  }, [token, user]);

  return (
    <Box>
      <Box sx={{ mb: 3, display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box sx={{ width: 42, height: 42, borderRadius: 2, bgcolor: "rgba(37,99,235,0.1)", color: "#2563eb", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <HistoryIcon />
        </Box>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 800, color: "#111827" }}>Activity Log</Typography>
          <Typography variant="body2" color="text.secondary">Report updates and workflow changes</Typography>
        </Box>
      </Box>

      <Card sx={{ borderRadius: 3, border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
        <Divider />
        <CardContent sx={{ p: 0 }}>
          {loading ? (
            <Box sx={{ p: 6, display: "flex", justifyContent: "center" }}><CircularProgress /></Box>
          ) : activities.length === 0 ? (
            <Box sx={{ p: 6, textAlign: "center" }}>
              <Typography variant="body2" color="text.secondary">No recent report activity.</Typography>
            </Box>
          ) : (
            <Stack divider={<Divider />}>
              {activities.map((activity) => {
                const initials = activity.actor?.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "SY";
                const statusColor = activity.status === "published" ? "success" : activity.status === "rejected" ? "error" : activity.status === "draft" ? "warning" : "default";

                let timeLabel = "Recently";
                if (activity.timestamp) {
                  const date = new Date(activity.timestamp);
                  if (!Number.isNaN(date.getTime())) {
                    timeLabel = date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
                  }
                }

                return (
                  <Box key={activity.id} sx={{ px: 3, py: 2.25, display: "flex", alignItems: "center", gap: 2 }}>
                    <Avatar sx={{ width: 42, height: 42, bgcolor: "#2563eb", fontSize: "0.78rem", fontWeight: 800 }}>{initials}</Avatar>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" sx={{ color: "#111827" }}>
                        <Box component="span" sx={{ fontWeight: 800 }}>{activity.actor}</Box>{" "}
                        <Box component="span" sx={{ color: "#475569" }}>{activity.action}</Box>
                      </Typography>
                      <Typography variant="caption" sx={{ color: "#64748b", display: "block", mt: 0.25 }} noWrap>{activity.title}</Typography>
                    </Box>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Chip label={activity.status} size="small" color={statusColor} sx={{ fontWeight: 700, textTransform: "capitalize" }} />
                      <Typography variant="caption" sx={{ color: "#94a3b8", minWidth: 135, textAlign: "right" }}>{timeLabel}</Typography>
                    </Stack>
                  </Box>
                );
              })}
            </Stack>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}

export default ActivityLog;
