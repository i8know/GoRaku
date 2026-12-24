import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../ui";
import { platform } from "../../platform";
import { QuestionPack } from "../../core/questionPack";
import {
  importQuestionPackFromJson,
  deleteQuestionPack
} from "../../lib/questionPackStorage";

interface ExtraMaterialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  packs: QuestionPack[];
  onPackUpdated: () => void;
  notify?: (type: "success" | "error" | "info", msg: string) => void;
}

export default function ExtraMaterialsModal({
  isOpen,
  onClose,
  packs,
  onPackUpdated,
  notify
}: ExtraMaterialsModalProps) {
  const [activeTab, setActiveTab] = useState<"guide" | "packs" | "license">("guide");
  const [jsonText, setJsonText] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handlePickJsonFile = async () => {
    const files = await platform.files.pickFiles({ accept: ".json", multiple: false });
    const file = files[0];
    if (!file) return;
    const content = await file.text();
    const res = await importQuestionPackFromJson(content);
    if (res.success && res.pack) {
      notify?.("success", `Paket '${res.pack.title}' berhasil diimpor!`);
      onPackUpdated();
      setJsonText("");
    } else {
      notify?.("error", `Impor gagal: ${res.errors?.join(", ")}`);
    }
  };

  const handlePasteSubmit = async () => {
    if (!jsonText.trim()) return;
    const res = await importQuestionPackFromJson(jsonText);
    if (res.success && res.pack) {
      notify?.("success", `Paket '${res.pack.title}' berhasil diimpor!`);
      onPackUpdated();
      setJsonText("");
    } else {
      notify?.("error", `Impor gagal: ${res.errors?.join(", ")}`);
    }
  };

  const handleDeletePack = async (packId: string) => {
    await deleteQuestionPack(packId);
    setConfirmDeleteId(null);
    notify?.("info", "Paket soal berhasil dihapus.");
    onPackUpdated();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="extra-materials-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div className="w-full max-w-2xl bg-[var(--panel)] rounded-2xl border border-[var(--garis)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-[var(--tinta)]">
        {/* Header Modal */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--garis)] bg-[var(--tsuki)] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[var(--mizu-soft)] text-[var(--ai-teks)] flex items-center justify-center">
              <Icon name="book" size={18} />
            </div>
            <div>
              <h3 id="extra-materials-title" className="font-bold text-base text-[var(--tinta)] [font-family:var(--font-serif)]">
                Materi Tambahan
              </h3>
              <p className="text-[11px] text-[var(--tinta-2)]">
                Panduan resmi ujian, manajemen bank soal, dan referensi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup materi tambahan"
            className="p-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg text-[var(--tinta-2)] hover:text-[var(--tinta)] hover:bg-[var(--mizu-soft)] transition-colors"
            title="Tutup dialog"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex border-b border-[var(--garis)] px-5 pt-2 gap-3 bg-[var(--tsuki)]/50 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("guide")}
            className={`pb-3 pt-1 min-h-[44px] sm:min-h-0 text-xs font-semibold border-b-2 transition-all whitespace-nowrap ${
              activeTab === "guide"
                ? "border-[var(--ai-teks)] text-[var(--ai-teks)]"
                : "border-transparent text-[var(--tinta-2)] hover:text-[var(--tinta)]"
            }`}
          >
            Panduan Ujian JLPT
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("packs")}
            className={`pb-3 pt-1 min-h-[44px] sm:min-h-0 text-xs font-semibold border-b-2 transition-all whitespace-nowrap ${
              activeTab === "packs"
                ? "border-[var(--ai-teks)] text-[var(--ai-teks)]"
                : "border-transparent text-[var(--tinta-2)] hover:text-[var(--tinta)]"
            }`}
          >
            {`Kelola Paket Soal (${packs.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("license")}
            className={`pb-3 pt-1 min-h-[44px] sm:min-h-0 text-xs font-semibold border-b-2 transition-all whitespace-nowrap ${
              activeTab === "license"
                ? "border-[var(--ai-teks)] text-[var(--ai-teks)]"
                : "border-transparent text-[var(--tinta-2)] hover:text-[var(--tinta)]"
            }`}
          >
            Lisensi & Atribusi
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-[var(--tinta-2)]">
          {activeTab === "guide" && (
            <div className="space-y-4 leading-relaxed">
              <div className="p-4 rounded-xl bg-[var(--mizu-soft)] border border-[var(--garis)] text-[var(--tinta)]">
                <h4 className="font-bold text-sm mb-1 [font-family:var(--font-serif)] text-[var(--ai-teks)]">
                  Standar Format Ujian JLPT N5
                </h4>
                <p className="text-[var(--tinta-2)]">
                  Ujian Kemampuan Bahasa Jepang (JLPT) level N5 dirancang untuk mengukur pemahaman dasar
                  bahasa Jepang yang dipelajari di kelas maupun lingkungan sehari-hari.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--garis)] bg-[var(--tsuki)]">
                  <div className="font-bold text-[var(--tinta)] mb-1 [font-family:var(--font-serif)]">1. Kosakata</div>
                  <div className="text-[11px] text-[var(--tinta-2)]">文字・語彙</div>
                  <div className="mt-2 text-[var(--ai-teks)] font-semibold">20 Menit</div>
                  <div className="text-[11px] text-[var(--tinta-2)] mt-0.5">Membaca & Menulis Kanji N5</div>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--garis)] bg-[var(--tsuki)]">
                  <div className="font-bold text-[var(--tinta)] mb-1 [font-family:var(--font-serif)]">2. Tata Bahasa & Baca</div>
                  <div className="text-[11px] text-[var(--tinta-2)]">文法・読解</div>
                  <div className="mt-2 text-[var(--ai-teks)] font-semibold">40 Menit</div>
                  <div className="text-[11px] text-[var(--tinta-2)] mt-0.5">Partikel, Pola Kalimat & Bacaan</div>
                </div>

                <div className="p-3.5 rounded-xl border border-[var(--garis)] bg-[var(--tsuki)]">
                  <div className="font-bold text-[var(--tinta)] mb-1 [font-family:var(--font-serif)]">3. Mendengarkan</div>
                  <div className="text-[11px] text-[var(--tinta-2)]">聴解</div>
                  <div className="mt-2 text-[var(--ai-teks)] font-semibold">30 Menit</div>
                  <div className="text-[11px] text-[var(--tinta-2)] mt-0.5">Audio Percakapan Sehari-hari</div>
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--garis)] pt-3">
                <h5 className="font-bold text-[var(--tinta)]">Kriteria Kelulusan Resmi:</h5>
                <ul className="list-disc list-inside space-y-1 text-[var(--tinta-2)]">
                  <li><strong>Skor Total:</strong> Minimal 80 dari 180 poin (≥ 44.4%).</li>
                  <li><strong>Nilai Minimal per Seksi:</strong> Minimal 19 poin untuk Bagian Pengetahuan Bahasa dan minimal 19 poin untuk Bagian Mendengarkan.</li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === "packs" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => void handlePickJsonFile()}
                  className="flex-1 py-2.5 px-3 min-h-[44px] sm:min-h-0 rounded-xl border border-[var(--garis-kontrol)] bg-[var(--panel)] text-[var(--tinta)] font-medium hover:border-[var(--ai)] hover:text-[var(--ai-teks)] flex items-center justify-center gap-2 transition-colors"
                >
                  <Icon name="upload" size={16} />
                  <span>Unggah Berkas .json</span>
                </button>
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-[var(--tinta-2)]">
                  Atau Tempel JSON QuestionPack:
                </label>
                <textarea
                  rows={4}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  placeholder='{ "id": "custom-pack", "level": "N5", ... }'
                  className="w-full p-2.5 font-mono text-[11px] rounded-xl border border-[var(--garis-kontrol)] bg-[var(--tsuki)] text-[var(--tinta)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ai)] focus:border-[var(--ai)]"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!jsonText.trim()}
                    onClick={handlePasteSubmit}
                    className="btn-kon !rounded-xl !py-2 !px-4 !text-xs min-h-[44px] sm:min-h-0"
                  >
                    Pasang Paket
                  </button>
                </div>
              </div>

              <div className="border-t border-[var(--garis)] pt-3 space-y-2">
                <h5 className="font-bold text-[var(--tinta)]">
                  Paket Soal Terpasang:
                </h5>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {packs.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl border border-[var(--garis)] bg-[var(--tsuki)] flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-[var(--tinta)]">
                          {p.title}
                        </div>
                        <div className="text-[10px] text-[var(--tinta-2)]">
                          ID: <code>{p.id}</code> • Level: {p.level} • {p.stats.totalQuestions} soal
                        </div>
                      </div>
                      {confirmDeleteId === p.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeletePack(p.id)}
                            className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[var(--shu)] text-white text-xs font-semibold hover:brightness-95 transition"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[var(--garis-kontrol)] text-xs text-[var(--tinta-2)] hover:text-[var(--tinta)] transition-colors"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          aria-label={`Hapus paket ${p.title}`}
                          className="p-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-[var(--shu-teks)] hover:bg-[color-mix(in_srgb,var(--shu)_12%,transparent)] rounded-lg transition-colors"
                          title="Hapus paket"
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "license" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--mizu-soft)] border border-[var(--garis)] text-[var(--tinta)] space-y-1">
                <div className="font-bold text-sm text-[var(--ai-teks)]">Pemberitahuan & Penafian Resmi JLPT</div>
                <p className="text-[11px] text-[var(--tinta-2)] leading-relaxed">
                  Soal-soal latihan di dalam aplikasi ini adalah <strong>soal orisinal bergaya JLPT N5</strong>,
                  <strong> BUKAN</strong> soal resmi dari <em>The Japan Foundation</em> maupun <em>JEES</em>.
                </p>
              </div>

              <div className="space-y-2">
                <h5 className="font-bold text-[var(--tinta)]">Sumber Korpus Terbuka:</h5>
                <ul className="space-y-2">
                  <li className="p-2.5 rounded-lg border border-[var(--garis)] bg-[var(--tsuki)]">
                    <strong>JMdict & KANJIDIC2 (EDRDG):</strong> Lisensi Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0).
                  </li>
                  <li className="p-2.5 rounded-lg border border-[var(--garis)] bg-[var(--tsuki)]">
                    <strong>Tatoeba Project:</strong> Lisensi Creative Commons Attribution 2.0 France (CC BY 2.0 FR).
                  </li>
                </ul>
              </div>

              <div className="pt-2">
                <Link
                  to="/license"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 font-semibold text-[var(--ai-teks)] hover:underline"
                >
                  <span>Lihat Dokumentasi Lengkap Lisensi & Atribusi →</span>
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--garis)] flex justify-end bg-[var(--tsuki)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[44px] sm:min-h-0 text-xs font-semibold rounded-xl bg-[var(--mizu-soft)] hover:brightness-95 text-[var(--tinta)] transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
