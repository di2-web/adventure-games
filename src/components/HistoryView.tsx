import { Trash2, Clock, Image as ImageIcon } from 'lucide-react';
import type { SavedSession } from '../types';

interface HistoryViewProps {
  sessions: SavedSession[];
  activeSessionId: string | null;
  onSelectSession: (session: SavedSession) => void;
  onDeleteSession: (id: string) => void;
}

const SOURCE_LABELS: Record<SavedSession['sourceType'], string> = {
  upload: '写真アップロード',
  sample: 'サンプル写真',
  camera: 'ライブカメラ',
  video: '動画フレーム',
};

export function HistoryView({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}: HistoryViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="pb-3 border-b border-[#DFDDD5]">
        <h2 className="text-[18px] font-bold text-[#1A1918]">解析履歴</h2>
        <p className="text-[13px] text-[#625F58] mt-0.5">
          このブラウザ内に保存された盤面スナップショットです。いつでも開いて続きから整理できます。
        </p>
      </div>

      {sessions.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DFDDD5] p-12 text-center text-[#625F58] text-[14px]">
          保存された履歴はまだありません。写真やカメラ映像を解析すると自動で保存されます。
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sessions.map((session) => {
            const isActive = activeSessionId === session.id;
            return (
              <div
                key={session.id}
                className={`group bg-white rounded-xl border overflow-hidden flex flex-col transition-colors ${
                  isActive
                    ? 'border-[#1E5245] ring-2 ring-[#1E5245]/20'
                    : 'border-[#DFDDD5] hover:border-[#1E5245]/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectSession(session)}
                  className="text-left flex flex-col flex-1"
                >
                  <div className="aspect-[16/10] w-full bg-[#EAE7DF] overflow-hidden relative">
                    {session.thumbnailUrl || session.imageSrc ? (
                      <img
                        src={session.thumbnailUrl || session.imageSrc}
                        alt={session.analysis.boardTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#8A857A]">
                        <ImageIcon className="w-6 h-6" />
                      </div>
                    )}
                  </div>
                  <div className="p-3.5 flex flex-col gap-1 flex-1">
                    <div className="flex items-center gap-1.5 text-[11.5px] text-[#625F58]">
                      <span>{SOURCE_LABELS[session.sourceType]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {session.analysis.items.length}件
                      </span>
                    </div>
                    <h3 className="text-[14.5px] font-bold text-[#1A1918] line-clamp-1">
                      {session.analysis.boardTitle}
                    </h3>
                    <p className="text-[12px] text-[#625F58] line-clamp-1">
                      {session.sourceName}
                    </p>
                    <div className="mt-auto pt-2 flex items-center gap-1 text-[11.5px] text-[#8A857A] font-mono tabular-nums">
                      <Clock className="w-3 h-3" />
                      {new Date(session.createdAt).toLocaleString('ja-JP')}
                    </div>
                  </div>
                </button>
                <div className="px-3.5 py-2 border-t border-[#ECE9E1] bg-[#FAF9F6] flex items-center justify-between">
                  <span className="text-[11.5px] text-[#1E5245] font-medium">
                    {isActive ? '表示中' : 'クリックして開く'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    aria-label="履歴を削除"
                    className="p-1 text-[#8A857A] hover:text-[#9A3F32] transition-colors rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
