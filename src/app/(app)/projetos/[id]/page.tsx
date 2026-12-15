import { notFound } from "next/navigation";
import { Suspense } from "react";

import { StudioApp } from "@/components/StudioApp";
import { isProjectId } from "@/lib/project-routes";

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  // `params` is URL data: awaiting it at the top of the page blocks the static shell.
  // The promise is handed to a Suspense boundary instead, so the shell prerenders
  // and the validation streams in at request time.
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <ValidatedProject params={params} />
    </Suspense>
  );
}

async function ValidatedProject({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isProjectId(id)) notFound();

  return <StudioApp />;
}
