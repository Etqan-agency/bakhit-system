"use client";
import RootError from "./error";
import "@/ui/styles/tokens.css";
import "@/ui/styles/system.css";
import "@/ui/styles/additions.css";

/** When even the frame of the pages broke, by an answer that stopped halfway for example. It replaces the whole document. */
export default function GlobalError() {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <title>CRM عبدالله بخيت</title>
        <RootError retry={() => window.location.reload()} />
      </body>
    </html>
  );
}
