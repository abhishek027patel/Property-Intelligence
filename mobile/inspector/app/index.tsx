import { Link, Stack } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { formatDateTime } from "@pi/domain/format";
import type { InspectionJob } from "@pi/domain/inspection";
import { sampleJobs } from "@pi/domain/sample-inspection";
import { useResource } from "@pi/mobile-kit/api";
import { sampleMode } from "@/lib/config";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Loading, SampleTag } from "@pi/mobile-kit/ui";

/** Jobs assigned to this inspector (the API returns only their own, SSOT 34). */
export default function Jobs() {
  const { data, error, loading, reload } = useResource<InspectionJob[]>("/v1/inspector/jobs", sampleJobs, true);
  return (
    <View style={{ flex: 1, backgroundColor: color.canvas }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/settings" asChild>
              <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={12}>
                <Text style={{ color: color.blue, fontSize: 16 }}>Settings</Text>
              </Pressable>
            </Link>
          ),
        }}
      />
      {data === null && loading ? (
        <Loading label="Loading your inspections…" />
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(j) => j.id}
          contentContainerStyle={{ padding: space.md, gap: space.sm }}
          refreshControl={sampleMode ? undefined : <RefreshControl refreshing={loading} onRefresh={() => void reload()} tintColor={color.soft} />}
          ListHeaderComponent={
            <View style={{ gap: space.sm, marginBottom: space.sm }}>
              {sampleMode && (
                <>
                  <SampleTag />
                  <Text style={type.small}>Sample mode: no server is set for this build. These are not real inspections.</Text>
                </>
              )}
              {error && <Banner tone="bad">{error.message}</Banner>}
            </View>
          }
          ListEmptyComponent={error ? undefined : <Text style={type.body}>No inspections are assigned to you right now.</Text>}
          renderItem={({ item }) => (
            <Link href={{ pathname: "/jobs/[jobId]", params: { jobId: item.id } }} asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.propertyTitle}, ${item.address}, ${formatDateTime(item.scheduledAt)}${item.returned ? ", sent back by quality review" : ""}`}
                style={({ pressed }) => ({ backgroundColor: pressed ? color.raised : color.surface, borderWidth: 1, borderColor: color.line, padding: space.md, gap: 4 })}
              >
                <Text style={type.kicker}>
                  {item.id} · {formatDateTime(item.scheduledAt)}
                </Text>
                <Text style={type.strong}>{item.propertyTitle}</Text>
                <Text style={type.small}>{item.address}</Text>
                {item.returned && <Text style={[type.small, { color: color.orange }]}>Sent back by quality review: {item.returned.reason}</Text>}
              </Pressable>
            </Link>
          )}
        />
      )}
    </View>
  );
}
