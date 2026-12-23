import type { Metadata } from "next";
import { MechanicView } from "@/components/mechanic/mechanic-view";

export const metadata: Metadata = { title: "AI Mechanic" };

export default function MechanicPage() {
  return <MechanicView />;
}
