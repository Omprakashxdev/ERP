import { notFound } from "next/navigation";
import { Suspense } from "react";
import Preview from "@/components/progress-redesign/preview";

export default function RedesignPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <Preview />
    </Suspense>
  );
}
