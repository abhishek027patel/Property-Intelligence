import { redirect } from "next/navigation";

/** Settings moved into the admin console; old links keep working. */
export default function Page() {
  redirect("/admin/ai");
}
