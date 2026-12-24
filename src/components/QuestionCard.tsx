import { useState } from "react";
import { QuestionItem } from "../core/questionPack";
import { renderQuestionPrompt } from "./jlpt/furiganaHelper";

export interface QuestionCardProps {
  question: QuestionItem;
  questionNumber: number;
  totalQuestions: number;
  showFurigana: boolean;
  onToggleFurigana?: () => void;
  onAnswer?: (isCorrect: boolean, selectedIndex: number) => void;
  userAnswer?: number | null;
}

export default function QuestionCard({
  question,
  questionNumber,
  totalQuestions,
  showFurigana,
  onToggleFurigana,
  onAnswer,
  userAnswer: controlledAnswer,
}: QuestionCardProps) {
  const [internalAnswer, setInternalAnswer] = useState<number | null>(null);
  const selectedIndex = controlledAnswer !== undefined ? controlledAnswer : internalAnswer;
  const hasAnswered = selectedIndex !== null && selectedIndex !== undefined;

  const handleSelectOption = (idx: number) => {
    if (hasAnswered) return;
    setInternalAnswer(idx);
    const isCorrect = idx === question.correctIndex;
    onAnswer?.(isCorrect, idx);
  };

  const renderPrompt = () => (
    <div
      className="text-2xl font-medium tracking-wide leading-relaxed text-[var(--tinta)] [font-family:var(--font-serif)]"
      dangerouslySetInnerHTML={{ __html: renderQuestionPrompt(question, showFurigana) }}
    />
  );

  const typeLabels: Record<string, string> = {
    G1_KANJI_READING: "Membaca Kanji (G1)",
    G2_KANJI_WRITING: "Penulisan Kanji (G2)",
    G3_PARTICLES: "Partikel Tata Bahasa (G3)",
    G4_CONTEXT_VOCAB: "Kosakata Konteks (G4)",
  };

  const instructionLabels: Record<string, string> = {
    G1_KANJI_READING: "Pilihlah cara baca yang benar untuk kata yang bergaris bawah:",
    G2_KANJI_WRITING: "Pilihlah bentuk kanji yang tepat untuk kata yang bergaris bawah:",
    G3_PARTICLES: "Pilihlah partikel yang paling tepat untuk melengkapi bagian rumpang:",
    G4_CONTEXT_VOCAB: "Pilihlah kata yang paling tepat sesuai konteks kalimat:",
  };

  const optionLabels = ["1", "2", "3", "4"];

  return (
    <div className="w-full max-w-2xl mx-auto bg-[var(--panel)] rounded-[var(--r-box)] border border-[var(--garis)] p-6 md:p-8 transition-colors">
      {/* Header bar */}
      <div className="flex items-center justify-between pb-4 mb-6 border-b border-[var(--garis)] gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 text-xs font-semibold rounded-[var(--r-pill)] bg-[var(--mizu-soft)] text-[var(--kon)]">
            JLPT {question.level} • {typeLabels[question.type] || question.type}
          </span>
          {question.review.status === "draft" && (
            <span className="px-2 py-0.5 text-xs font-semibold rounded-[var(--r-sm)] bg-[var(--tsuki)] text-[var(--tinta-2)] border border-[var(--garis)]">
              Draf
            </span>
          )}
          <span className="text-xs text-[var(--teks-redup)] font-medium">
            {`Soal ${questionNumber} dari ${totalQuestions}`}
          </span>
        </div>

        {/* Sakelar Furigana */}
        {onToggleFurigana && (
          <button
            type="button"
            onClick={onToggleFurigana}
            aria-pressed={showFurigana}
            className={`flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-[var(--r-box)] transition-colors border ${
              showFurigana
                ? "bg-[var(--kon)] text-white border-[var(--kon)]"
                : "bg-[var(--tsuki)] text-[var(--tinta)] border-[var(--garis-kontrol)] hover:border-[var(--ai)]"
            }`}
            title="Sembunyikan atau tampilkan furigana pada kalimat"
          >
            <span>あ/A</span>
            <span>Furigana: {showFurigana ? "ON" : "OFF"}</span>
          </button>
        )}
      </div>

      {/* Konten Prompt Kalimat */}
      <div className="mb-8 p-4 bg-[var(--tsuki)] rounded-[var(--r-box)] border border-[var(--garis)]">
        <div className="text-xs text-[var(--tinta-2)] mb-2 font-semibold">
          {instructionLabels[question.type] || "Pilihlah jawaban yang paling tepat:"}
        </div>
        {renderPrompt()}
      </div>

      {/* Pilihan Jawaban */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-6">
        {question.options.map((opt, idx) => {
          let btnStyle =
            "border-[var(--garis-kontrol)] bg-[var(--panel)] text-[var(--tinta)] hover:border-[var(--ai)] hover:bg-[var(--tsuki)]";
          let badgeStyle = "bg-[var(--tsuki)] text-[var(--tinta-2)]";

          if (hasAnswered) {
            if (idx === question.correctIndex) {
              btnStyle =
                "border-[var(--ok)] bg-[var(--mizu-soft)] text-[var(--tinta)] ring-2 ring-[var(--ok)]/30";
              badgeStyle = "bg-[var(--ok)] text-white";
            } else if (idx === selectedIndex) {
              btnStyle =
                "border-[var(--shu)] bg-[rgba(185,60,34,0.08)] text-[var(--tinta)]";
              badgeStyle = "bg-[var(--shu)] text-white";
            } else {
              btnStyle = "opacity-55 border-[var(--garis)] bg-[var(--panel)] text-[var(--tinta-2)]";
            }
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={hasAnswered}
              onClick={() => handleSelectOption(idx)}
              className={`flex items-center gap-3.5 p-4 rounded-[var(--r-box)] border text-left font-medium transition-colors ${btnStyle}`}
            >
              <span
                className={`w-7 h-7 flex items-center justify-center rounded-[var(--r-sm)] text-xs font-bold shrink-0 ${badgeStyle}`}
              >
                {optionLabels[idx]}
              </span>
              <span className="text-lg tracking-wide [font-family:var(--font-serif)]">{opt}</span>
              {hasAnswered && idx === question.correctIndex && (
                <span className="ml-auto text-[var(--ok)] text-sm font-bold">✓</span>
              )}
              {hasAnswered && idx === selectedIndex && idx !== question.correctIndex && (
                <span className="ml-auto text-[var(--shu)] text-sm font-bold">✗</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Pembahasan & Penjelasan setelah menjawab */}
      {hasAnswered && (
        <div
          data-testid="explanation-panel"
          className="mt-6 pt-6 border-t border-[var(--garis)] space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-[var(--tinta)]">
              {selectedIndex === question.correctIndex ? (
                <span className="text-[var(--ok)] font-bold">
                  ✓ Jawaban Anda Benar!
                </span>
              ) : (
                <span className="text-[var(--shu)] font-bold">
                  ✗ Belum Tepat. Kunci jawaban: {question.options[question.correctIndex]}
                </span>
              )}
            </span>
          </div>

          <div className="bg-[var(--tsuki)] p-4 rounded-[var(--r-box)] border border-[var(--garis)] text-sm space-y-2">
            <div>
              <span className="text-[var(--tinta-2)] font-medium">Kata Kunci: </span>
              <span className="font-bold text-[var(--tinta)] [font-family:var(--font-serif)]">
                {question.explanation.targetWord}
              </span>{" "}
              <span className="text-[var(--tinta-2)]">
                【{question.explanation.reading}】
              </span>
              {question.explanation.meaningEn && (
                <span className="text-[var(--tinta-2)]">
                  : {question.explanation.meaningEn}
                </span>
              )}
            </div>

            {question.explanation.translationId && (
              <div>
                <span className="text-[var(--tinta-2)] font-medium">
                  Terjemahan Kalimat:{" "}
                </span>
                <span className="text-[var(--tinta)] italic">
                  “{question.explanation.translationId}”
                </span>
              </div>
            )}

            {/* Asal-usul data (Provenance) */}
            <div className="pt-2 mt-2 border-t border-[var(--garis)] text-xs text-[var(--teks-redup)] flex flex-wrap gap-x-4 gap-y-1">
              <span>{`JMdict ent_seq: ${question.provenance.jmdict_ent_seq}`}</span>
              <span>{`Tatoeba JPN #${question.provenance.tatoeba_jpn_id}`}</span>
              <span>{`Seed: ${question.provenance.seed}`}</span>
              <span className="text-[var(--ai)] font-medium">
                Bergaya JLPT N5, bukan soal resmi.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
