import { redirect } from "next/navigation";
import { SAMPLE_PROPERTY_ID } from "@/lib/sample/sample-property";

// Temporary entry point while the workspace is built; the homepage moves here once a design base is chosen.
export default function Home() {
  redirect(`/properties/${SAMPLE_PROPERTY_ID}/report`);
}
