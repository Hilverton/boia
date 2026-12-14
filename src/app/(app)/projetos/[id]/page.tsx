import { notFound } from "next/navigation";

import { StudioApp } from "@/components/StudioApp";
import { isProjectId } from "@/lib/project-routes";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isProjectId(id)) notFound();

  return <StudioApp />;
}
