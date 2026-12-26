import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { PRODUCTS } from "@pi/domain/operations";
import type { ProductSetting } from "@pi/domain/settings";
import { formatInr } from "@pi/domain/trust";
import { quoteAll, type BookingQuote, type CustomerJob } from "@pi/web-auth/customer";
import type { ApiError } from "@pi/mobile-kit/api-core";
import { color, space, type } from "@pi/mobile-kit/theme";
import { Banner, Button } from "@pi/mobile-kit/ui";
import { sampleMode, websiteUrl } from "@/lib/config";
import { useCustomerApi } from "@/lib/customer";
import { nextDates, shortDate } from "@/lib/booking-core";

const fallback: ProductSetting[] = Object.entries(PRODUCTS).filter(([, p]) => p.available).map(([name, p]) => ({ name, ...p, cityPrices: [] }));

const input = { minHeight: 48, borderWidth: 1, borderColor: color.line2, backgroundColor: color.surface, color: color.text, fontSize: 16, paddingHorizontal: space.md } as const;

/**
 * Book an inspection (SSOT 84), as on the website: the admin's products and city prices, offers and a coupon checked
 * by the API before it counts, the terms when a new version needs accepting. The booking keeps the price shown.
 */
export default function Book() {
  const { propertyId = "" } = useLocalSearchParams<{ propertyId: string }>();
  const api = useCustomerApi();
  const [products, setProducts] = useState<ProductSetting[]>(fallback);
  const [product, setProduct] = useState(fallback[0]?.name ?? "");
  const [quotes, setQuotes] = useState<Record<string, BookingQuote>>({});
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<string | null>(null);
  const [couponNote, setCouponNote] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [accessContact, setAccessContact] = useState("");
  const [notes, setNotes] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(false);
  const [policies, setPolicies] = useState<{ needed: boolean; draft: boolean; version: string } | null>(null);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CustomerJob | null>(null);
  const [dates] = useState(() => nextDates(14, Date.now()));

  useEffect(() => {
    if (sampleMode) return;
    void api
      .products()
      .then(async (list) => {
        if (list.length === 0) return;
        setProducts(list);
        setProduct((p) => (list.some((x) => x.name === p) ? p : (list[0]?.name ?? p)));
        setQuotes(await quoteAll(api, propertyId, list.map((p) => p.name)));
      })
      .catch(() => undefined);
    void api
      .privacy()
      .then((p) => setPolicies({ needed: p.needsAcceptance, draft: !p.policies.reviewedByCounsel, version: p.policies.termsVersion }))
      .catch(() => setPolicies(null));
  }, [api, propertyId]);

  const selected = products.find((p) => p.name === product) ?? products[0];
  const q = quotes[product];
  const any = Object.values(quotes)[0];
  const blocked = any && !any.bookingsOpen ? "New bookings are paused for now. Please try again later." : any && !any.cityServed ? `We do not inspect in ${any.city} yet. We will let you know when we do.` : null;

  const applyCoupon = async (code: string, forProduct: string) => {
    setCouponNote(null);
    try {
      const r = await api.quote(propertyId, forProduct, code);
      if (r.couponProblem) {
        setCoupon(null);
        setCouponNote(r.couponProblem);
        setQuotes((all) => ({ ...all, [forProduct]: { ...r, couponProblem: null } }));
        return;
      }
      setCoupon(code);
      setQuotes((all) => ({ ...all, [forProduct]: r }));
      setCouponNote(`${r.offer?.label ?? "Code"} applied.`);
    } catch (e) {
      setCouponNote((e as ApiError).message);
    }
  };

  const submit = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const job = await api.bookInspection(propertyId, {
        product,
        ...(coupon ? { coupon } : {}),
        notes,
        accessContact: selected.siteVisit ? accessContact : "",
        preferredDates: selected.siteVisit && date ? [date] : [],
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        whatsappOptIn: whatsapp && phone.trim() !== "",
        ...(policies?.needed ? { acceptPolicies: accept } : {}),
      });
      setDone(job);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const pay = async (jobId: string) => {
    try {
      // The payment page of the payment provider, in the phone's browser; the app never sees card details.
      await WebBrowser.openBrowserAsync(await api.paymentLink(jobId));
    } catch (e) {
      setError((e as ApiError).message);
    }
  };

  if (done) {
    return (
      <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.md }}>
        <Banner tone="ok">Request received at {formatInr(done.priceInr)}, including taxes. We will confirm a time with you.</Banner>
        {error && <Banner tone="bad">{error}</Banner>}
        {done.payOnline && done.payment === "PENDING" ? (
          <Button label="Pay online now" onPress={() => void pay(done.id)} />
        ) : (
          <Text style={type.body}>Our team confirms payment with you before the inspection.</Text>
        )}
        <Button label="Go to the property" kind="ghost" onPress={() => router.replace({ pathname: "/properties/[propertyId]", params: { propertyId } })} />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ backgroundColor: color.canvas }} contentContainerStyle={{ padding: space.md, gap: space.lg }} keyboardShouldPersistTaps="handled">
      {sampleMode && <Banner tone="info">Sample mode: booking needs the real service. Nothing is sent from this build.</Banner>}
      {blocked && <Banner tone="bad">{blocked}</Banner>}
      <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel="Product">
        {products.map((p) => {
          const pq = quotes[p.name];
          const on = p.name === product;
          return (
            <Pressable key={p.name} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { setProduct(p.name); if (coupon) void applyCoupon(coupon, p.name); }} style={{ borderWidth: 1, borderColor: on ? color.blue : color.line, backgroundColor: on ? color.raised : color.surface, padding: space.md, gap: 4 }}>
              <Text style={type.strong}>{p.name}</Text>
              <Text style={type.small}>{p.description}</Text>
              <Text style={[type.body, { color: color.text }]}>
                {pq && pq.discountInr > 0 ? `${formatInr(pq.priceInr)} (was ${formatInr(pq.listPriceInr)} · ${pq.offer?.label ?? "offer"})` : formatInr(pq ? pq.priceInr : p.priceInr)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ gap: space.xs }}>
        <Text style={type.kicker}>COUPON CODE (OPTIONAL)</Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <TextInput accessibilityLabel="Coupon code" value={couponInput} maxLength={20} autoCapitalize="characters" onChangeText={(v) => setCouponInput(v.toUpperCase())} style={[input, { flex: 1 }]} />
          <Button label="Apply" kind="ghost" disabled={!couponInput.trim()} onPress={() => void applyCoupon(couponInput.trim(), product)} />
        </View>
        {couponNote && <Text style={type.small}>{couponNote}</Text>}
      </View>

      {selected?.siteVisit && (
        <>
          <View style={{ gap: space.xs }}>
            <Text style={type.kicker}>PREFERRED DATE (OPTIONAL)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {dates.map((d) => {
                const on = d === date;
                return (
                  <Pressable key={d} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={shortDate(d)} onPress={() => setDate(on ? null : d)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderWidth: 1, borderColor: on ? color.blue : color.line2, backgroundColor: on ? color.raised : "transparent" }}>
                    <Text style={{ color: on ? color.text : color.soft, fontSize: 15 }}>{shortDate(d)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <View style={{ gap: space.xs }}>
            <Text style={type.kicker}>WHO GIVES THE INSPECTOR ACCESS? (OPTIONAL)</Text>
            <TextInput accessibilityLabel="Who gives the inspector access" value={accessContact} maxLength={200} onChangeText={setAccessContact} placeholder="e.g. seller's agent, society office" placeholderTextColor={color.muted} style={input} />
          </View>
        </>
      )}

      <View style={{ gap: space.xs }}>
        <Text style={type.kicker}>ANYTHING WE SHOULD LOOK AT CLOSELY? (OPTIONAL)</Text>
        <TextInput accessibilityLabel="Anything we should look at closely" value={notes} maxLength={1000} multiline onChangeText={setNotes} style={[input, { minHeight: 88, paddingVertical: space.sm, textAlignVertical: "top" }]} />
      </View>
      <View style={{ gap: space.xs }}>
        <Text style={type.kicker}>MOBILE NUMBER (OPTIONAL)</Text>
        <TextInput accessibilityLabel="Mobile number" value={phone} maxLength={16} keyboardType="phone-pad" autoComplete="tel" onChangeText={setPhone} placeholder="10-digit Indian mobile" placeholderTextColor={color.muted} style={input} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <Switch accessibilityLabel="WhatsApp updates" value={whatsapp && phone.trim() !== ""} disabled={phone.trim() === ""} onValueChange={setWhatsapp} />
        <Text style={[type.small, { flex: 1 }]}>Send me updates about this inspection on WhatsApp (scheduling, report ready). You can ask us to stop at any time.</Text>
      </View>
      {policies?.needed && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Switch accessibilityLabel="Accept the terms and privacy notice" value={accept} onValueChange={setAccept} />
          <Text style={[type.small, { flex: 1 }]} onPress={() => websiteUrl && void WebBrowser.openBrowserAsync(`${websiteUrl}/privacy`)}>
            I accept the terms and privacy notice (version {policies.version}{policies.draft ? ", draft pending legal review" : ""}). Tap to read them.
          </Text>
        </View>
      )}
      {q && (
        <Text style={[type.body, { color: color.text }]} accessibilityRole="summary">
          You pay {formatInr(q.priceInr)}{q.discountInr > 0 ? ` (${formatInr(q.listPriceInr)} − ${formatInr(q.discountInr)}, ${q.offer?.label ?? "offer"})` : ""}, including taxes.
        </Text>
      )}
      <Text style={type.small}>After you request it, you can pay online if available; otherwise our team confirms payment with you before the inspection.</Text>
      {error && <Banner tone="bad">{error}</Banner>}
      <Button label="Request inspection" busy={busy} disabled={sampleMode || blocked !== null || (policies?.needed === true && !accept)} onPress={() => void submit()} />
    </ScrollView>
  );
}
