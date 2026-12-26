import { useEffect, useRef, useState } from "react";
import { Check, Copy, Hash, Heart, LogOut, MailPlus, Sparkles, X } from "lucide-react";
import type { Session, BoothState } from "@/lib/session";
import { Print } from "./Print";
import styles from "./Room.module.css";

type Props = { s: BoothState; booth: Session };

function Invitation({ s, booth }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(s.invite);
      setCopied(true);
      booth.error("");
    } catch {
      field.current?.select();
      booth.error("Select the eight digits above and copy them manually.");
    }
  }
  return (
    <>
      <MailPlus className="dialogIcon" />
      <h2 id="dialog-title">Invite your partner</h2>
      <p>Send this private code to your partner and keep this tab open.</p>
      <input
        type="text"
        data-testid="invite-code"
        className={styles.code}
        ref={field}
        aria-label="Private booth code"
        value={s.invite.slice(0, 4) + " " + s.invite.slice(4)}
        readOnly
        onClick={(e) => e.currentTarget.select()}
        onCopy={(e) => {
          e.preventDefault();
          e.clipboardData.setData("text/plain", s.invite);
        }}
      />
      <button className="mainButton" onClick={copy} aria-live="polite">
        {copied ? <Check /> : <Copy />}
        {copied ? "Copied!" : "Copy code"}
      </button>
      <p>
        Ask them to open Milina on their device, tap <b>Join with code</b> and enter these 8 digits.
      </p>
    </>
  );
}

function Join({ s, booth }: Props) {
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);

  function update(raw: string) {
    // Accept a grouped code, but never extract unrelated digits from a URL or message.
    const digits = raw.trim().replace(/[ -]/g, "");
    const valid = /^[0-9]{0,8}$/.test(digits);
    setCode(valid ? digits : "");
    setInvalid(!valid);
    if (s.error) booth.error("");
  }

  return (
    <form
      className={styles.join}
      onSubmit={(e) => {
        e.preventDefault();
        if (!s.busy && code.length === 8) void booth.join(code);
      }}
    >
      <Hash className="dialogIcon" />
      <h2 id="dialog-title">Join with code</h2>
      <p id="code-hint">Enter the 8 digits your partner sent you.</p>
      <input
        data-testid="code-input"
        className={styles.code}
        type="text"
        name="booth-code"
        aria-label="Booth code"
        aria-describedby="code-hint"
        aria-invalid={invalid || !!s.error}
        inputMode="numeric"
        enterKeyHint="go"
        autoComplete="one-time-code"
        placeholder="0000 0000"
        value={code}
        disabled={s.busy}
        onChange={(e) => update(e.currentTarget.value)}
        onPaste={(e) => {
          e.preventDefault();
          update(e.clipboardData.getData("text/plain"));
        }}
      />
      {invalid && (
        <p className="error" role="alert">
          Use just the 8 digits of the booth code.
        </p>
      )}
      <button type="submit" className="mainButton" data-testid="join" disabled={s.busy || code.length !== 8}>
        <Heart />
        {s.busy ? "Joining…" : "Join booth"}
      </button>
      <p className="fine">
        {s.camera
          ? "Your camera is on. Joining will share it with your partner."
          : "You can turn on your camera when you’re ready."}
      </p>
    </form>
  );
}

export function Dialogs({ s, booth }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    if (s.modal) el.showModal();
    if (s.modal === "join") el.querySelector<HTMLInputElement>('input[name="booth-code"]')?.focus();
    return () => el.close();
  }, [s.modal]);
  const close = () => {
    if (!s.busy) booth.modal(null);
  };
  const end = s.modal === "end";
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialogBox">
        <button className="circle exit" aria-label="Close" onClick={close} disabled={s.busy}>
          <X />
        </button>
        {s.modal === "help" && (
          <>
            <Heart className="dialogIcon" />
            <h2 id="dialog-title">How it works</h2>
            <ol>
              <li>
                Tap <b>Invite partner</b> and send your partner the 8-digit code. They open Milina and tap{" "}
                <b>Join with code</b>.
              </li>
              <li>
                Choose a print size and turn on both cameras. Each of you can pick a filter. Use{" "}
                <b>Adjust → Manual</b> to drag it onto your head.
              </li>
              <li>
                Your partner taps <b>I’m ready</b>. Tap <b>Take photos</b> and pose for each countdown.
              </li>
              <li>
                Retake any pose. Tap <b>Customize</b> to place stickers on the print. Save a copy before
                ending the booth.
              </li>
            </ol>
            <p className={styles.modes}>
              <b>Live</b> shows video. <b>Fast preview</b> shows a quick stream of pictures. <b>Snapshots</b>{" "}
              update less often. Tap your partner’s badge to retry live video.
            </p>
            <p className="fine">Camera only, no microphone. Rooms expire after two hours.</p>
            <button className="mainButton" onClick={close}>
              Got it
            </button>
          </>
        )}
        {s.modal === "invite" && <Invitation s={s} booth={booth} />}
        {s.modal === "join" && <Join s={s} booth={booth} />}
        {s.modal === "preview" && (
          <>
            <h2 id="dialog-title">Print preview</h2>
            <div className="previewWrap">
              <Print s={s} />
            </div>
            <p className="fine">
              {s.settings.size.replace("x", " × ")} inches ·{" "}
              {s.pairs.length ? "Your photos" : "Sample photos"}
            </p>
          </>
        )}
        {(end || s.modal === "reset") && (
          <>
            {end ? <LogOut className="dialogIcon" /> : <Sparkles className="dialogIcon" />}
            <h2 id="dialog-title">{end ? "End this booth?" : "Start a new set?"}</h2>
            <p>
              {end
                ? "This closes the room for both of you and deletes the photos from the booth."
                : "This clears the current photos for both of you. You’ll stay in the same room."}{" "}
              Save any prints you want to keep first.
            </p>
            <div className="dialogActions">
              <button className="tool" onClick={close} disabled={s.busy}>
                Cancel
              </button>
              <button
                data-testid={end ? "confirm-end" : "confirm-reset"}
                className="mainButton"
                disabled={s.busy}
                onClick={end ? booth.end : booth.reset}
              >
                {end ? "End booth" : "New set"}
              </button>
            </div>
          </>
        )}
        {s.error && (
          <p className="error" role="alert">
            {s.error}
          </p>
        )}
      </div>
    </dialog>
  );
}
