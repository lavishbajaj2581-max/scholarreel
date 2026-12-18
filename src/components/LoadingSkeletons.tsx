import React from 'react';

export const FeedLoadingSkeleton: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Loading published research reels"
      className="flex flex-col h-[calc(100vh-3.5rem)] w-full overflow-hidden animate-pulse"
    >
      {/* Interests Bar Skeleton */}
      <div className="w-full border-b border-[#181C3A]/12 bg-white/90 px-3 sm:px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="h-4 w-16 rounded-md bg-[#181C3A]/10" />
            <div className="h-7 w-24 rounded-lg bg-[#181C3A]/12" />
            <div className="h-7 w-36 rounded-lg bg-[#181C3A]/10" />
            <div className="h-7 w-28 rounded-lg bg-[#181C3A]/8 hidden sm:block" />
          </div>
          <div className="h-8 w-44 rounded-xl bg-[#4F46E5]/15 shrink-0" />
        </div>
      </div>

      {/* Main Split Skeleton */}
      <div className="flex-1 min-h-0 w-full flex overflow-hidden">
        {/* Desktop Playlist Rail Skeleton */}
        <aside className="hidden xl:flex flex-col w-72 shrink-0 border-r border-[#181C3A]/12 bg-[#F7F4ED]/80 p-4 gap-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#181C3A]/10">
            <div className="h-3.5 w-28 rounded bg-[#181C3A]/12" />
            <div className="h-3 w-10 rounded bg-[#181C3A]/10" />
          </div>
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-[#181C3A]/12 bg-white p-3.5 space-y-2"
            >
              <div className="flex justify-between">
                <div className="h-3 w-20 rounded bg-[#4F46E5]/15" />
                <div className="h-3 w-10 rounded bg-[#181C3A]/10" />
              </div>
              <div className="h-4 w-full rounded bg-[#181C3A]/12" />
              <div className="h-3 w-3/4 rounded bg-[#181C3A]/10" />
            </div>
          ))}
        </aside>

        {/* Center 9:16 Vertical Reel Card Skeleton */}
        <div className="flex-1 flex items-center justify-center px-3 sm:px-6 py-4">
          <div className="flex items-center justify-center gap-3 sm:gap-4 w-full max-w-[540px]">
            <div className="w-full max-w-[420px] min-h-[650px] sm:h-[710px] rounded-3xl bg-white border border-[#181C3A]/15 p-4 flex flex-col justify-between shadow-sm">
              <div className="space-y-3">
                <div className="grid grid-cols-5 gap-1.5">
                  {[0, 1, 2, 3, 4].map((seg) => (
                    <div key={seg} className="space-y-1">
                      <div className="h-1.5 rounded-full bg-[#181C3A]/12" />
                      <div className="h-2.5 w-10 rounded bg-[#181C3A]/8" />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-1">
                  <div className="flex gap-2">
                    <div className="h-5 w-24 rounded-md bg-[#10B981]/15" />
                    <div className="h-5 w-20 rounded-md bg-[#181C3A]/10" />
                  </div>
                  <div className="h-4 w-16 rounded bg-[#181C3A]/10" />
                </div>
              </div>

              <div className="space-y-3 my-auto py-4">
                <div className="h-3 w-20 rounded bg-[#4F46E5]/18" />
                <div className="h-6 w-5/6 rounded-lg bg-[#181C3A]/15" />
                <div className="h-48 w-full rounded-2xl bg-[#F7F4ED] border border-[#181C3A]/10" />
                <div className="h-3.5 w-full rounded bg-[#181C3A]/10" />
                <div className="h-3.5 w-4/5 rounded bg-[#181C3A]/8" />
              </div>

              <div className="space-y-2.5 pt-2 border-t border-[#181C3A]/10">
                <div className="h-8 w-full rounded-xl bg-[#F7F4ED]" />
                <div className="flex items-center justify-between">
                  <div className="flex gap-2">
                    <div className="h-8 w-20 rounded-xl bg-[#4F46E5]/20" />
                    <div className="h-8 w-8 rounded-xl bg-[#181C3A]/10" />
                    <div className="h-8 w-8 rounded-xl bg-[#181C3A]/10" />
                  </div>
                  <div className="h-4 w-24 rounded bg-[#181C3A]/10" />
                </div>
              </div>
            </div>

            {/* Right Action Rail Skeleton */}
            <div className="flex flex-col items-center gap-2.5 shrink-0">
              {[0, 1, 2, 3, 4, 5, 6].map((btn) => (
                <div
                  key={btn}
                  className="w-10 h-10 rounded-full bg-white border border-[#181C3A]/12"
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const WorkspaceLoadingSkeleton: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Loading research workspace"
      className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5 animate-pulse"
    >
      <div className="flex items-center justify-between">
        <div className="h-8 w-32 rounded-xl bg-white border border-[#181C3A]/12" />
        <div className="flex gap-2">
          <div className="h-8 w-24 rounded-xl bg-white border border-[#181C3A]/12" />
          <div className="h-8 w-20 rounded-xl bg-white border border-[#181C3A]/12" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <div className="h-[520px] rounded-3xl bg-white border border-[#181C3A]/15" />
          <div className="h-36 rounded-3xl bg-white border border-[#181C3A]/15" />
        </div>
        <div className="lg:col-span-5 h-[560px] rounded-3xl bg-white border border-[#181C3A]/15" />
      </div>
    </div>
  );
};

export const AdminQueueSkeleton: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Loading moderation queue"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 animate-pulse"
    >
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-[#F7F4ED]/80 border border-[#181C3A]/12 p-4 space-y-3"
        >
          <div className="flex justify-between">
            <div className="h-3.5 w-28 rounded bg-[#4F46E5]/15" />
            <div className="h-3.5 w-24 rounded bg-[#181C3A]/10" />
          </div>
          <div className="h-4 w-full rounded bg-[#181C3A]/12" />
          <div className="h-3.5 w-5/6 rounded bg-[#181C3A]/10" />
          <div className="flex justify-between pt-2 border-t border-[#181C3A]/10">
            <div className="h-7 w-24 rounded-xl bg-white" />
            <div className="h-7 w-20 rounded-xl bg-white" />
          </div>
        </div>
      ))}
    </div>
  );
};
