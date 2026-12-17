import { useLocalSearchParams } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import type { ChecklistItem, InspectionJob } from "@pi/domain/inspection";
import { getInspectionJob, residentialChecklist, sampleJobs } from "@pi/domain/sample-inspection";
import { useResource } from "@/lib/api";
import { sections } from "@/lib/checklist-core";
import { sampleMode } from "@/lib/config";
import { color, space, type } from "@/lib/theme";
import { Banner, Button, Loading, SampleTag } from "@/components/ui";

/** One inspection: where, when, access, the customer's concerns and the checklist (SSOT 34, 141.3). */
export default function JobDetail() {
  const { jobId = "" } = useLocalSearchParams<{ jobId: string }>();
  const jobs = useResource<InspectionJob[]>("/v1/inspector/jobs", sampleJobs);
  const checklist = useResource<ChecklistItem[]>(jobId ? `/v1/inspector/jobs/${encodeURIComponent(jobId)}/checklist` : null, residentialChecklist);
  const job = sampleMode ? getInspectionJob(jobId) : jobs.data?.find((j) => j.id === jobId);
  const error = jobs.error ?? checklist.error;

  if (!job && (jobs.loading || jobs.data === null) && !error) return <Loading label="Loading the inspection…" />;
  if (!job) {
    return (
      <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.md }}>
        <Banner tone="bad">{error?.message ?? "This inspection is not assigned to you."}</Banner>
      </View>
    );
  }
  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      {sampleMode && <SampleTag />}
      <View style={{ gap: 4 }}>
        <Text style={type.kicker}>{job.id}</Text>
        <Text style={type.title} accessibilityRole="header">{job.propertyTitle}</Text>
        <Text style={type.body}>{job.address}</Text>
      </View>
      <Fact label="When" value={formatDateTime(job.scheduledAt)} />
      <Fact label="Access" value={job.accessContact || "Not given. Ask operations before you go."} />
      {job.customerNotes ? <Fact label="The buyer asked" value={job.customerNotes} /> : null}
      {error && <Banner tone="bad">{error.message}</Banner>}
      <Banner tone="info">Capturing the inspection on this phone (checklist, photos, measurements, offline) arrives in the next version of the app. Until then, use the inspector page of the staff web app.</Banner>
      <Button label="Start inspection" disabled accessibilityHint="Available in the next version of the app" />
      <Text style={type.heading} accessibilityRole="header">Checklist ({checklist.data?.length ?? 0} items)</Text>
      {checklist.data === null && checklist.loading ? <Loading label="Loading the checklist…" /> : null}
      {sections(checklist.data ?? []).map((s) => (
        <View key={s.category} style={{ gap: space.xs }}>
          <Text style={type.kicker}>{s.category.toUpperCase()}</Text>
          {s.items.map((item) => (
            <View key={item.id} style={{ borderWidth: 1, borderColor: color.line, backgroundColor: color.surface, padding: space.md, gap: 4 }}>
              <Text style={type.strong}>{item.label}</Text>
              <Text style={type.small}>{item.guidance}</Text>
              {item.measurement && <Text style={[type.small, { color: color.cyan }]}>Measure: {item.measurement.label} ({item.measurement.unit})</Text>}
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={type.kicker}>{label.toUpperCase()}</Text>
      <Text style={[type.body, { color: color.text }]}>{value}</Text>
    </View>
  );
}
