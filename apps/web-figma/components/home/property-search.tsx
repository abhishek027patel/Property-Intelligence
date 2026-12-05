"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { INTAKE_PATH } from "@/lib/content/home";

/** Homepage entry: hands whatever the user typed (address, project name or URL) to the intake flow. */
export default function PropertySearch() {
  const router = useRouter();
  const [value, setValue] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const source = value.trim();
    router.push(source ? `${INTAKE_PATH}?source=${encodeURIComponent(source)}` : INTAKE_PATH);
  };

  return (
    <form className="home-search" onSubmit={submit} role="search">
      <span aria-hidden="true">01</span>
      <label htmlFor="home-property-source" className="sr-only">
        Property address, project name or listing URL
      </label>
      <input
        id="home-property-source"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Enter an address, project name or paste a property URL"
        autoComplete="off"
        maxLength={500}
      />
      <button type="submit">
        Check property <i aria-hidden="true">→</i>
      </button>
    </form>
  );
}
