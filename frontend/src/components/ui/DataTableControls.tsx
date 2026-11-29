'use client';

import React from 'react';
import { Search, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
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
  sortBy: string;
  onSortByChange: (val: string) => void;
  sortOptions: SortOption[];
  sortOrder: 'ASC' | 'DESC';
  onSortOrderChange: (val: 'ASC' | 'DESC') => void;
  page: number;
  pageSize: number; // 0 = Tất cả, 10, 20, 50
  totalRecords: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newSize: number) => void;
}

export function DataTableControls({
  search,
  onSearchChange,
  searchPlaceholder = 'Nhập từ khóa tìm kiếm...',
  filters = [],
  sortBy,
  onSortByChange,
  sortOptions,
  sortOrder,
  onSortOrderChange,
  page,
  pageSize,
  totalRecords,
  onPageChange,
  onPageSizeChange,
}: DataTableControlsProps) {
  const effectivePageSize = pageSize <= 0 ? Math.max(totalRecords, 1) : pageSize;
  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(totalRecords / effectivePageSize));

  return (
    <div className="space-y-3">
      {/* Thanh công cụ Tìm kiếm, Lọc và Sắp xếp */}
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

        {/* Sắp xếp */}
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
      </div>

      {/* Thanh Phân trang: 10, 20, 50, Tất cả */}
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
            Tổng cộng <strong className="text-zinc-200 font-semibold">{totalRecords}</strong> mục
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span>
            Trang <strong className="text-zinc-200 font-semibold">{page}</strong> / {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label="Trang trước"
              className="w-8 h-8 rounded-full bg-white/[0.04] border-white/[0.08] hover:border-violet-400/50"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label="Trang sau"
              className="w-8 h-8 rounded-full bg-white/[0.04] border-white/[0.08] hover:border-violet-400/50"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
