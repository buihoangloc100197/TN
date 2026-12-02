'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search, ArrowUpDown } from 'lucide-react';
import { Input, Select, Button } from '@/components/ui/shadcn';
import { cn } from '@/lib/utils';

export interface FilterOption {
  label: string;
  value: string;
}

export interface SortOption {
  label: string;
  value: string;
}

interface DataTableControlsProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  filters?: {
    label: string;
    value: string;
    options: FilterOption[];
    onChange: (val: string) => void;
  }[];
  sortBy?: string;
  onSortByChange?: (val: string) => void;
  sortOptions?: SortOption[];
  sortOrder?: 'ASC' | 'DESC';
  onSortOrderChange?: (val: 'ASC' | 'DESC') => void;
  page: number;
  pageSize: number; // 0 = Tất cả, 10, 20, 50
  totalRecords: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newSize: number) => void;
}

function buildPageRange(current: number, total: number): Array<number | 'dots'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'dots'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('dots');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('dots');
  pages.push(total);
  return pages;
}

export function DataTableControls({
  search,
  onSearchChange,
  searchPlaceholder = 'Tìm kiếm nhanh...',
  filters = [],
  sortBy,
  onSortByChange,
  sortOptions = [],
  sortOrder = 'DESC',
  onSortOrderChange,
  page,
  pageSize,
  totalRecords,
  onPageChange,
  onPageSizeChange,
}: DataTableControlsProps) {
  const effectivePageSize = pageSize <= 0 ? Math.max(totalRecords, 1) : pageSize;
  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(totalRecords / effectivePageSize));
  const [jumpInput, setJumpInput] = useState(String(page));

  useEffect(() => {
    setJumpInput(String(page));
  }, [page]);

  const pageNumbers = useMemo(() => buildPageRange(page, totalPages), [page, totalPages]);

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(jumpInput);
    if (!Number.isNaN(target) && target >= 1) {
      const clamped = Math.min(totalPages, Math.max(1, Math.floor(target)));
      onPageChange(clamped);
      setJumpInput(String(clamped));
    } else {
      setJumpInput(String(page));
    }
  };

  return (
    <div className="space-y-3">
      {/* Thanh công cụ Tìm kiếm nhanh, Lọc và Sắp xếp */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] backdrop-blur-xl p-3.5 shadow-lg">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <Input
              type="text"
              value={search}
              onChange={(e) => {
                onSearchChange(e.target.value);
                onPageChange(1);
              }}
              placeholder={searchPlaceholder}
              className="pl-10"
            />
          </div>

          {filters.map((f, idx) => (
            <Select
              key={idx}
              value={f.value}
              onChange={(e) => {
                f.onChange(e.target.value);
                onPageChange(1);
              }}
              aria-label={f.label}
              className="w-auto min-w-[160px]"
            >
              <option value="">{f.label}: Tất cả</option>
              {f.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          ))}
        </div>

        {/* Sắp xếp (nếu có) */}
        {sortOptions.length > 0 && sortBy && onSortByChange && onSortOrderChange && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 hidden sm:inline">Sắp xếp:</span>
            <Select
              value={sortBy}
              onChange={(e) => onSortByChange(e.target.value)}
              aria-label="Tiêu chí sắp xếp"
              className="w-auto min-w-[155px]"
            >
              {sortOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSortOrderChange(sortOrder === 'ASC' ? 'DESC' : 'ASC')}
              className="h-10 rounded-2xl px-3.5 bg-white/[0.04] border-white/[0.09] hover:border-violet-500/40"
              title="Đổi thứ tự sắp xếp"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-violet-400" />
              <span>{sortOrder === 'ASC' ? 'Tăng dần' : 'Giảm dần'}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Thanh Phân trang chuẩn: <<  1  2  3  >>  + Ô nhập số trang cần đến */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-2">
          <span>Hiển thị:</span>
          <div className="inline-flex items-center gap-1 rounded-full bg-white/[0.03] border border-white/[0.08] p-1">
            {[
              { label: '10', value: 10 },
              { label: '20', value: 20 },
              { label: '50', value: 50 },
              { label: 'Tất cả', value: 0 },
            ].map((sizeOpt) => {
              const active = pageSize === sizeOpt.value;
              return (
                <button
                  key={sizeOpt.label}
                  type="button"
                  onClick={() => {
                    onPageSizeChange(sizeOpt.value);
                    onPageChange(1);
                  }}
                  className={cn(
                    'px-3 py-1 rounded-full text-xs font-medium transition-all',
                    active
                      ? 'bg-gradient-to-r from-violet-600 to-indigo-500 text-white shadow-sm shadow-violet-500/30'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                  )}
                >
                  {sizeOpt.label}
                </button>
              );
            })}
          </div>
          <span className="ml-1">
            Tổng <strong className="text-zinc-200 font-semibold">{totalRecords}</strong> mục
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Nút << (lùi 1 trang), số trang 1 2 3..., nút >> (tiến 1 trang) */}
          <div className="inline-flex items-center gap-1 rounded-2xl bg-white/[0.03] border border-white/[0.08] p-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(Math.max(1, page - 1))}
              aria-label="Lùi 1 trang"
              title="Lùi 1 trang"
              className="px-2.5 h-8 rounded-xl font-bold text-xs text-zinc-200 hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              &lt;&lt;
            </button>

            {pageNumbers.map((item, idx) =>
              item === 'dots' ? (
                <span key={`dots-${idx}`} className="px-2 text-zinc-500 select-none">
                  ...
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => onPageChange(item)}
                  className={cn(
                    'min-w-[32px] h-8 px-2 rounded-xl text-xs font-semibold transition-all',
                    page === item
                      ? 'bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 shadow-sm'
                      : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
                  )}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, page + 1))}
              aria-label="Tiến tới 1 trang"
              title="Tiến tới 1 trang"
              className="px-2.5 h-8 rounded-xl font-bold text-xs text-zinc-200 hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              &gt;&gt;
            </button>
          </div>

          {/* Ô text nhập số trang cần đến */}
          <form onSubmit={handleJumpSubmit} className="inline-flex items-center gap-1.5">
            <span className="text-zinc-400 whitespace-nowrap">Đến trang:</span>
            <input
              type="text"
              inputMode="numeric"
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value.replace(/[^0-9]/g, ''))}
              aria-label="Nhập số trang cần đến"
              className="w-14 h-8 px-2 rounded-xl bg-white/[0.05] border border-white/[0.12] text-center text-xs font-semibold text-white outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              className="h-8 px-2.5 rounded-xl bg-white/[0.06] hover:bg-cyan-500/20 border border-white/[0.1] hover:border-cyan-400/40 text-xs font-medium text-cyan-200 transition-colors"
            >
              Đi
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
