import { Hash, LoaderCircle, MailPlus } from "lucide-react";
import type { BoothState, Session } from "@/lib/session";
import styles from "./Room.module.css";

export function RoomButtons({ s, booth }: { s: BoothState; booth: Session }) {
  const creating = s.busy && s.modal !== "join";
  if (s.connected) {
    return (
      <button className="floatAction" data-testid="invite" onClick={booth.invite} disabled={s.busy}>
        <MailPlus />
        Invite partner
      </button>
    );
  }

  return (
    <div className={styles.actions}>
      <button type="button" data-testid="invite" onClick={booth.invite} disabled={s.busy}>
        {creating ? <LoaderCircle className="spin" /> : <MailPlus />}
        {creating ? "Creating…" : "Invite partner"}
      </button>
      <button type="button" data-testid="join-code" onClick={() => booth.modal("join")} disabled={s.busy}>
        <Hash />
        Join with code
      </button>
    </div>
  );
}
