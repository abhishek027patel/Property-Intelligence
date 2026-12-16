"use client";

import { useRouter } from "next/navigation";
import ProfileForm from "@/components/profile-form";
import Shell from "@/components/shell";

export default function Register() {
  const router = useRouter();
  return (
    <Shell>
      <p className="pp-kicker">Register your business</p>
      <h1 className="pp-title">Your business</h1>
      <p className="pp-lede">Our team checks every business before it receives quote requests. You can upload your documents on the next screen.</p>
      <div className="pp-section">
        <ProfileForm initial={null} onSaved={() => router.push("/profile")} />
      </div>
    </Shell>
  );
}
