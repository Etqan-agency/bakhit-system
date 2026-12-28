"use client";
import AppError from "./(app)/error";

/** For what the shell itself could not load, and for the pages in front of it. */
export default function RootError(props: { retry: () => void }) {
  return (
    <main style={{ position: "relative", maxWidth: 560, margin: "18vh auto 0", padding: 16 }}>
      <AppError {...props} />
    </main>
  );
}
