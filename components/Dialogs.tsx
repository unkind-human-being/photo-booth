import { useEffect, useRef, useState } from "react";
import { Camera, Check, Copy, Heart, Link2, LogOut, Share2, Sparkles, X } from "lucide-react";
import type { Session, BoothState } from "@/lib/session";
import { Print } from "./Print";

type Props = { s: BoothState; booth: Session };

function Invitation({ s, booth }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [share, setShare] = useState(false);
  useEffect(() => {
    if (typeof navigator.share === "function") queueMicrotask(() => setShare(true));
  }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(s.invite);
      setCopied(true);
    } catch {
      field.current?.select();
      booth.error("Select and copy the link above to send it manually.");
    }
  }
  return (
    <>
      <Link2 className="dialogIcon" />
      <h2 id="dialog-title">Invite your partner</h2>
      <p>Send this private link to one person. Keep this tab open while they join.</p>
      <input
        type="text"
        data-testid="invite-url"
        className="url"
        ref={field}
        aria-label="Private invite link"
        value={s.invite}
        readOnly
        onClick={(e) => e.currentTarget.select()}
      />
      <div className="dialogActions">
        <button className="mainButton" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied!" : "Copy link"}
        </button>
        {share && (
          <button
            className="tool"
            onClick={() =>
              navigator.share({ title: "Milina Photo Booth", url: s.invite }).catch((e: DOMException) => {
                if (e.name !== "AbortError") void copy();
              })
            }
          >
            <Share2 /> Share
          </button>
        )}
      </div>
    </>
  );
}

export function Dialogs({ s, booth }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    if (s.modal) el.showModal();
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
                Choose a photo size, frame color and caption. Tap <b>Invite partner</b> and send the private
                link.
              </li>
              <li>
                Open the link on a second device. Turn on both cameras. Your partner taps <b>I’m ready</b>.
              </li>
              <li>
                Tap <b>Take photos</b> and stay on this screen. The timer counts down for each pose.
              </li>
              <li>
                Retake any pose, finish the design, and each download your own copy before ending the booth.
              </li>
            </ol>
            <p className="fine">
              Camera only, no microphone. Rooms expire after two hours. Only share your link with someone you
              trust.
            </p>
            <button className="mainButton" onClick={close}>
              Got it
            </button>
          </>
        )}
        {s.modal === "invite" && <Invitation s={s} booth={booth} />}
        {s.modal === "join" && (
          <>
            <Camera className="dialogIcon" />
            <h2 id="dialog-title">Join the booth?</h2>
            <p>
              Your partner invited you to take photos together. Your camera stays off until you turn it on. No
              microphone needed.
            </p>
            <button className="mainButton" data-testid="join" disabled={s.busy} onClick={booth.join}>
              <Heart />
              {s.busy ? "Joining…" : "Join booth"}
            </button>
          </>
        )}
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
