import { useState } from "react";
import { StickerEditor } from "./StickerEditor";
import styles from "./StickerEditor.module.css";
import { Check, Eye, Heart, PencilLine, Sparkles, Sticker } from "lucide-react";
import { COLORS, COUNTS, type Size } from "@/lib/protocol";
import type { BoothState, Session } from "@/lib/session";
import { LayoutIcon } from "./Art";

type Props = { s: BoothState; booth: Session };

export function SettingsPanel({ s, booth }: Props) {
  const [editing, setEditing] = useState(false);
  const settings = s.settings;
  const guest = s.role === "guest";
  const locked = guest || s.shots.length > 0 || s.busy;
  return (
    <aside className="settings" aria-label="Photo settings">
      <div className="panelHead">
        <h2>
          <Sparkles size={22} className="pink" />
          Your print
        </h2>
        <button className="preview" onClick={() => booth.modal("preview")}>
          <Eye size={16} /> Preview
        </button>
      </div>
      <section>
        <h3>Photo size</h3>
        <div className="sizeList">
          {Object.keys(COUNTS).map((k) => {
            const size = k as Size;
            const active = size === settings.size;
            return (
              <button
                key={size}
                data-testid={"size-" + size}
                className="sizeButton"
                aria-pressed={active}
                disabled={locked}
                onClick={() => booth.settings({ size })}
              >
                <LayoutIcon size={size} />
                <b>{size.replace("x", " × ")}</b>
                <span>
                  {COUNTS[size]} {size === "2x2" ? "photo" : "photos"}
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h3>Frame color</h3>
        <div className="colors">
          {(Object.keys(COLORS) as (keyof typeof COLORS)[]).map((color) => (
            <button
              key={color}
              title={color}
              aria-label={color + " frame"}
              aria-pressed={settings.color === color}
              style={{ backgroundColor: COLORS[color] }}
              disabled={guest}
              onClick={() => booth.settings({ color })}
            >
              {color === settings.color && (
                <Check size={17} strokeWidth={3} color={color === "noir" ? "white" : "#773c54"} />
              )}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>
          <label htmlFor="caption">Caption</label>
        </h3>
        <div className="caption">
          <Heart size={17} strokeWidth={2.4} />
          <input
            type="text"
            value={settings.caption}
            maxLength={30}
            id="caption"
            placeholder="Write something sweet"
            readOnly={guest}
            onChange={(e) => booth.settings({ caption: e.target.value })}
          />
          {!guest && <PencilLine size={16} />}
        </div>
      </section>
      <div className={styles.row}>
        <span>
          <Sticker size={19} className="pink" /> Stickers
        </span>
        {!guest && (
          <button
            type="button"
            className={styles.edit}
            disabled={s.busy || s.next >= 0}
            data-testid="edit-stickers"
            aria-label="Edit stickers"
            onClick={() => setEditing(true)}
          >
            <PencilLine /> Customize
          </button>
        )}
        <button
          type="button"
          className={styles.switch}
          disabled={guest}
          role="switch"
          aria-label="Stickers"
          aria-checked={settings.stickers}
          onClick={() => booth.settings({ stickers: !settings.stickers })}
        >
          <span className="toggle" />
        </button>
      </div>
      {editing && !guest && <StickerEditor s={s} booth={booth} close={() => setEditing(false)} />}
      {guest && <p className="guestInfo">Your partner sets the print style.</p>}
    </aside>
  );
}
