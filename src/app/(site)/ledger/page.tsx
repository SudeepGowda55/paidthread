import { pageMeta } from "@/lib/site";
import { Ledger } from "@/components/ledger/ledger";
import chaos from "../../../../data/chaos-200.json";

export const metadata = pageMeta(
  "/ledger",
  "Ledger",
  "Every webhook request with its address and HMAC check, every delivery the API tried, what the reconciler fixed, and a panel that sends forged and replayed webhooks.",
);

export default function LedgerPage() {
  return <Ledger chaos={chaos} />;
}
