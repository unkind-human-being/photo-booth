"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleHelp, LockKeyhole, LogOut, Volume2, VolumeX, X } from "lucide-react";
import { Backdrop, Brand } from "@/components/Art";
import { Booth, status } from "@/components/Booth";
import { Dialogs } from "@/components/Dialogs";
import { SettingsPanel } from "@/components/SettingsPanel";
import { Session } from "@/lib/session";

export default function Home() {
  const [booth] = useState(() => new Session());
  const s = useSyncExternalStore(booth.subscribe, booth.get, booth.get);
  useEffect(() => booth.mount(), [booth]);
  const info = status(s);

  return (
    <main>
      <Backdrop />
      <header>
        <button className="navButton help" onClick={() => booth.modal("help")} aria-label="How it works">
          <CircleHelp />
          <span>How it works</span>
        </button>
        <Brand />
        <div className="navRight">
          <button
            className="navButton"
            aria-label={s.sound ? "Mute sound" : "Enable sound"}
            onClick={booth.toggleSound}
            title={s.sound ? "Mute sound" : "Enable sound"}
          >
            {s.sound ? <Volume2 /> : <VolumeX />}
          </button>
          {s.connected && (
            <button
              className="navButton leave"
              data-testid="end"
              onClick={() => booth.modal("end")}
              aria-label="End booth"
            >
              <LogOut />
              <span>End booth</span>
            </button>
          )}
        </div>
      </header>
      <div className="workspace">
        <Booth s={s} booth={booth} />
        <div className="status" role="status">
          {info || (
            <>
              <LockKeyhole size={15} /> Private booth for two <span>·</span> Rooms expire in 2 hours
            </>
          )}
        </div>
        <SettingsPanel s={s} booth={booth} />
      </div>
      {s.error && !s.modal && (
        <div className="toast" role="alert">
          {s.error}
          <button onClick={() => booth.error("")} aria-label="Dismiss">
            <X />
          </button>
        </div>
      )}
      <Dialogs s={s} booth={booth} />
    </main>
  );
}
