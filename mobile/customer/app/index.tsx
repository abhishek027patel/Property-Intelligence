import { Link, Stack } from "expo-router";
import { FlatList, Linking, Pressable, RefreshControl, Text, View } from "react-native";
import { formatDate } from "@pi/domain/format";
import type { JobStatus } from "@pi/domain/operations";
import type { MyProperty } from "@pi/web-auth/customer";
import { useResource } from "@pi/mobile-kit/api";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button, Loading, SampleTag } from "@pi/mobile-kit/ui";
import { sampleMode, websiteUrl } from "@/lib/config";
import { sampleProperties } from "@/lib/sample";

const JOB_STATUS: Record<JobStatus, string> = {
  REQUESTED: "Inspection requested",
  SCHEDULED: "Inspection scheduled",
  IN_PROGRESS: "Inspection in progress",
  SUBMITTED: "Inspection done · report in review",
  QA_REVIEW: "Report in review",
  APPROVED: "Report approved · being delivered",
  DELIVERED: "Report delivered",
  CANCELLED: "Cancelled",
};

function status(p: MyProperty): string {
  if (p.reportAvailable) return "Report ready";
  const job = p.jobs[0];
  return job ? JOB_STATUS[job.status] : "No inspection booked yet";
}

/** The customer's properties (SSOT 141.4). Adding a property and booking come in the next version of the app. */
export default function MyProperties() {
  const { data, error, loading, reload } = useResource<MyProperty[]>("/v1/me/properties", sampleProperties, true);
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
        <Loading label="Loading your properties…" />
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: space.md, gap: space.sm }}
          refreshControl={sampleMode ? undefined : <RefreshControl refreshing={loading} onRefresh={() => void reload()} tintColor={color.soft} />}
          ListHeaderComponent={
            <View style={{ gap: space.sm, marginBottom: space.sm }}>
              {sampleMode && (
                <>
                  <SampleTag />
                  <Text style={type.small}>Sample mode: no server is set for this build. This is an illustrative property, not a real report.</Text>
                </>
              )}
              {error && <Banner tone="bad">{error.message}</Banner>}
            </View>
          }
          ListEmptyComponent={error ? undefined : <Text style={type.body}>No properties yet. Add one and book an inspection on the website; it appears here.</Text>}
          ListFooterComponent={
            websiteUrl ? (
              <View style={{ marginTop: space.lg, gap: space.sm }}>
                <Text style={type.small}>Adding a property and booking an inspection arrive in the next version of the app.</Text>
                <Button label="Add a property on the website" kind="ghost" onPress={() => void Linking.openURL(`${websiteUrl}/properties/new`)} />
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <Link href={{ pathname: "/properties/[propertyId]", params: { propertyId: item.id } }} asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${item.location}. ${status(item)}`}
                style={({ pressed }) => ({ backgroundColor: pressed ? color.raised : color.surface, borderWidth: 1, borderColor: color.line, padding: space.md, gap: 4 })}
              >
                <Text style={type.kicker}>{item.type.toUpperCase()} · ADDED {formatDate(item.createdAt).toUpperCase()}</Text>
                <Text style={type.strong}>{item.title}</Text>
                <Text style={type.small}>{item.location}</Text>
                <Text style={[type.small, { color: item.reportAvailable ? color.green : color.soft }]}>{status(item)}</Text>
              </Pressable>
            </Link>
          )}
        />
      )}
    </View>
  );
}
