import type { Metadata } from "next";
import { HostedPayment } from "./hosted";

export const metadata: Metadata = { title: "Test payment page (mock)", robots: { index: false } };

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  return <HostedPayment id={(await params).id} />;
}
