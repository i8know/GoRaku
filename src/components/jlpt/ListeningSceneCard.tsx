import { Icon } from "../../ui";

interface ListeningSceneCardProps {
  sceneKey?: string;
}

export default function ListeningSceneCard({ sceneKey }: ListeningSceneCardProps) {
  if (!sceneKey || sceneKey === "AUDIO_RESPONSE") return null;

  switch (sceneKey) {
    case "MAP_KISSATEN_MIDORI":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--tinta-2)]">
            <span className="font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
              <Icon name="target" size={14} />
              <span>地図イラスト（もんだい1・1番）</span>
            </span>
            <span>「きっさてん みどり」は 1〜4 のどれですか</span>
          </div>
          <svg
            viewBox="0 0 420 210"
            className="w-full max-w-md mx-auto rounded-xl bg-[var(--tsuki)] border border-[var(--garis)]"
            role="img"
            aria-label="Peta Kissaten Midori"
          >
            {/* Jalan Vertikal & Horizontal */}
            <rect x="175" y="10" width="54" height="190" fill="var(--mizu-soft)" />
            <rect x="20" y="78" width="380" height="48" fill="var(--mizu-soft)" />
            <line x1="202" y1="15" x2="202" y2="195" stroke="var(--panel)" strokeDasharray="6 6" strokeWidth="2" />
            <line x1="25" y1="102" x2="395" y2="102" stroke="var(--panel)" strokeDasharray="6 6" strokeWidth="2" />

            {/* Gedung 4 (Atas) */}
            <rect x="130" y="18" width="38" height="32" rx="4" fill="var(--panel)" stroke="var(--tinta)" strokeWidth="2" />
            <text x="149" y="39" textAnchor="middle" className="text-xs font-bold fill-[var(--tinta)]">4</text>

            {/* Bank & Gedung 3 (Kiri setelah belok kiri di perempatan) */}
            <rect x="92" y="132" width="68" height="34" rx="4" fill="var(--mizu-soft)" stroke="var(--kon)" strokeWidth="2" />
            <text x="126" y="153" textAnchor="middle" className="text-[11px] font-bold fill-[var(--kon)]">ぎんこう</text>

            <rect x="34" y="132" width="48" height="34" rx="4" fill="var(--panel)" stroke="var(--ai)" strokeWidth="2" />
            <text x="58" y="154" textAnchor="middle" className="text-xs font-bold fill-[var(--tinta)]">3</text>

            {/* Gedung 1 (Kiri Atas jalan) */}
            <rect x="34" y="36" width="48" height="34" rx="4" fill="var(--panel)" stroke="var(--tinta)" strokeWidth="2" />
            <text x="58" y="58" textAnchor="middle" className="text-xs font-bold fill-[var(--tinta)]">1</text>

            {/* Gedung 2 (Kanan perempatan) */}
            <rect x="255" y="36" width="48" height="34" rx="4" fill="var(--panel)" stroke="var(--tinta)" strokeWidth="2" />
            <text x="279" y="58" textAnchor="middle" className="text-xs font-bold fill-[var(--tinta)]">2</text>

            {/* Posisi Pembicara (Bawah) */}
            <circle cx="202" cy="182" r="10" fill="var(--shu)" />
            <text x="202" y="186" textAnchor="middle" className="text-[10px] font-bold fill-white">▲</text>
            <text x="248" y="186" textAnchor="middle" className="text-[11px] font-bold fill-[var(--tinta-2)]">現在地（ここ）</text>
          </svg>
        </div>
      );

    case "MAGAZINE_TOKEI_7":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="text-xs font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
            <Icon name="book" size={14} />
            <span>雑誌のイラスト（もんだい1・2番）</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { no: 1, title: "時計", month: "7月号", glyph: "時" },
              { no: 2, title: "時計", month: "8月号", glyph: "時" },
              { no: 3, title: "車", month: "7月号", glyph: "車" },
              { no: 4, title: "車", month: "8月号", glyph: "車" }
            ].map((m) => (
              <div
                key={m.no}
                className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-1.5 [font-family:var(--font-serif)]"
              >
                <div className="text-xs font-bold text-[var(--tinta-2)]">選択肢 {m.no}</div>
                <div className="w-10 h-10 mx-auto rounded bg-[var(--mizu-soft)] text-[var(--kon)] grid place-items-center text-lg font-bold">
                  {m.glyph}
                </div>
                <div className="font-bold text-base text-[var(--tinta)]">{m.title}</div>
                <div className="inline-block px-2 py-0.5 rounded bg-[var(--kon)] text-white text-xs font-bold">
                  {m.month}
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case "CALENDAR_LIBRARY_10":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="text-xs font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
            <Icon name="calendar" size={14} />
            <span>図書館カレンダー（もんだい1・3番）</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs border-collapse [font-family:var(--font-serif)]">
              <thead>
                <tr className="bg-[var(--tsuki)] text-[var(--tinta-2)]">
                  {["日", "月", "火", "水", "木", "金", "土"].map((d) => (
                    <th key={d} className="p-1.5 border border-[var(--garis)]">{d}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-2 border border-[var(--garis)]">2日</td>
                  <td className="p-2 border border-[var(--garis)] font-bold bg-[var(--mizu-soft)] text-[var(--kon)]">3日 ①</td>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)]">4日 休</td>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)]">5日 休</td>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)]">6日 休</td>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)] font-bold">7日 ②休</td>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)]">8日 休</td>
                </tr>
                <tr>
                  <td className="p-2 border border-[var(--garis)] bg-[rgba(185,60,34,0.08)] text-[var(--shu)] font-bold">9日 ③休</td>
                  <td className="p-2 border border-[var(--garis)] font-bold bg-[var(--mizu-soft)] text-[var(--kon)]">10日 ④</td>
                  <td className="p-2 border border-[var(--garis)]">11日</td>
                  <td className="p-2 border border-[var(--garis)]">12日</td>
                  <td className="p-2 border border-[var(--garis)]">13日</td>
                  <td className="p-2 border border-[var(--garis)]">14日</td>
                  <td className="p-2 border border-[var(--garis)]">15日</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      );

    case "SHOPPING_EGGS3_MILK1_FISH":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="text-xs font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
            <Icon name="list" size={14} />
            <span>買い物メモのイラスト（もんだい1・4番）</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs [font-family:var(--font-serif)]">
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-1">
              <div className="font-bold text-[var(--ai)]">1</div>
              <div>たまご × 1</div>
              <div>ぎゅうにゅう × 1</div>
              <div>さかな</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-1">
              <div className="font-bold text-[var(--ai)]">2</div>
              <div>たまご × 3</div>
              <div>ぎゅうにゅう × 1</div>
              <div>さかな</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-1">
              <div className="font-bold text-[var(--ai)]">3</div>
              <div>たまご × 1</div>
              <div>ぎゅうにゅう × 1</div>
              <div>にく</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-center space-y-1">
              <div className="font-bold text-[var(--ai)]">4</div>
              <div>たまご × 3</div>
              <div>ぎゅうにゅう × 1</div>
              <div>にく</div>
            </div>
          </div>
        </div>
      );

    case "CLASSROOM_2F_ROOM4":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="text-xs font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
            <Icon name="grid" size={14} />
            <span>校舎の案内図（もんだい1・6番）</span>
          </div>
          <div className="space-y-2 [font-family:var(--font-serif)] text-xs">
            <div className="grid grid-cols-5 gap-1.5 items-center">
              <span className="font-bold text-[var(--kon)]">2かい</span>
              <div className="p-2 rounded bg-[var(--tsuki)] text-center">1ばん</div>
              <div className="p-2 rounded bg-[var(--mizu-soft)] border border-[var(--ai)] text-center font-bold">2ばん (③)</div>
              <div className="p-2 rounded bg-[var(--tsuki)] text-center">3ばん</div>
              <div className="p-2 rounded bg-[var(--mizu-soft)] border border-[var(--ai)] text-center font-bold">4ばん (④)</div>
            </div>
            <div className="grid grid-cols-5 gap-1.5 items-center">
              <span className="font-bold text-[var(--tinta-2)]">1かい</span>
              <div className="p-2 rounded bg-[var(--mizu-soft)] border border-[var(--ai)] text-center font-bold">1ばん (①)</div>
              <div className="p-2 rounded bg-[var(--tsuki)] text-center">2ばん</div>
              <div className="p-2 rounded bg-[var(--mizu-soft)] border border-[var(--ai)] text-center font-bold">3ばん (②)</div>
              <div className="p-2 rounded bg-[var(--tsuki)] text-center">事務室</div>
            </div>
          </div>
        </div>
      );

    case "FLOOR_DIRECTORY_PIZZA":
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2">
          <div className="text-xs font-bold text-[var(--tinta)] inline-flex items-center gap-1.5">
            <Icon name="list" size={14} />
            <span>レストラン案内板（もんだい2・6番）</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs [font-family:var(--font-serif)]">
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)]">
              <div className="font-bold text-[var(--kon)] mb-1">4かい（4F）</div>
              <div>1. そば ／ 3. すし</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)]">
              <div className="font-bold text-[var(--ai)] mb-1">3かい（3F）</div>
              <div>2. ピザ ／ 4. カレー</div>
            </div>
          </div>
        </div>
      );

    case "SCENE_TIRED_FRIEND":
    case "SCENE_OFFER_CHOCOLATE":
    case "SCENE_ELEVATOR_BOARDING":
    case "SCENE_WALLET_FALLING":
    case "SCENE_CAFE_WAITING_COFFEE": {
      const sceneDescriptions: Record<string, { title: string; speakerRole: string; visual: string }> = {
        SCENE_TIRED_FRIEND: {
          title: "場面 1：歩いている友だちが汗をかいて疲れています",
          speakerRole: "あなた（→）が友だちに声をかけます",
          visual: "友だち（疲れている） ← 【あなた →】"
        },
        SCENE_OFFER_CHOCOLATE: {
          title: "場面 2：箱に入ったチョコレートを友だちに勧めています",
          speakerRole: "あなた（→）がチョコレートを差し出しています",
          visual: "【あなた →】（チョコレート） → 友だち"
        },
        SCENE_ELEVATOR_BOARDING: {
          title: "場面 3：エレベーターのドアが閉まりそうで、急いで乗ろうとしています",
          speakerRole: "走ってきた人（→）が中の人に言います",
          visual: "［エレベーターの中の人］ ← 【走ってきた人 →】"
        },
        SCENE_WALLET_FALLING: {
          title: "場面 4：前を歩く人の後ろポケットから財布が落ちそうです",
          speakerRole: "後ろを歩く人（→）が前の人に注意します",
          visual: "前の人（財布が落ちそう） ← 【後ろの人 →】"
        },
        SCENE_CAFE_WAITING_COFFEE: {
          title: "場面 5：テーブルにサンドイッチだけあり、注文したコーヒーがまだ来ません",
          speakerRole: "客（→）が店の人に尋ねます",
          visual: "【客 →】（コーヒー待ち） → 店の人"
        }
      };
      const info = sceneDescriptions[sceneKey];
      return (
        <div className="p-4 rounded-2xl bg-[var(--panel)] border border-[var(--garis)] shadow-sm space-y-2 text-center">
          <div className="text-xs font-bold text-[var(--ai)]">{info.title}</div>
          <div className="py-3 px-4 rounded-xl bg-[var(--tsuki)] border border-[var(--garis)] text-base sm:text-lg font-bold [font-family:var(--font-serif)]">
            {info.visual}
          </div>
          <div className="text-[11px] text-[var(--tinta-2)]">{info.speakerRole}</div>
        </div>
      );
    }

    default:
      return null;
  }
}
