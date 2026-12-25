"use client";
import { useParams } from "next/navigation";
import { Rehearsal } from "@/components/rehearsal";
import { Page } from "@/components/ui";
export default function RehearsalPage() {
  const { id } = useParams<{ id: string }>();
  return <Page title="Rehearse" back="/rehearse"><Rehearsal id={id} again="/rehearse" /></Page>;
}
