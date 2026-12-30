import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './ui/Button';

function getPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

export default function Pagination({
  page = 1,
  pageSize = 50,
  totalCount = 0,
  totalPages = 1,
  hasPrevPage,
  hasNextPage,
  onPageChange,
  disabled = false,
  singularLabel = 'entry',
  pluralLabel = 'entries',
  className = 'mt-4'
}) {
  if (!totalCount || totalCount <= 0) return null;

  const safePageSize = Math.max(1, Number(pageSize) || 1);
  const safeTotalPages = Math.max(1, Number(totalPages) || Math.ceil(totalCount / safePageSize));
  const safePage = Math.min(Math.max(1, Number(page) || 1), safeTotalPages);
  const startItem = (safePage - 1) * safePageSize + 1;
  const endItem = Math.min(safePage * safePageSize, totalCount);
  const canPrev = hasPrevPage !== undefined ? Boolean(hasPrevPage) : safePage > 1;
  const canNext = hasNextPage !== undefined ? Boolean(hasNextPage) : safePage < safeTotalPages;
  const label = totalCount === 1 ? singularLabel : pluralLabel;

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm ${className}`}
    >
      <div className="text-xs text-muted-foreground">
        Showing{' '}
        <strong className="text-foreground">{startItem.toLocaleString('en-IN')}</strong>
        –
        <strong className="text-foreground">{endItem.toLocaleString('en-IN')}</strong> of{' '}
        <strong className="text-foreground">{totalCount.toLocaleString('en-IN')}</strong> {label}
      </div>

      {safeTotalPages > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canPrev || disabled}
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
          >
            <ChevronLeft size={14} className="mr-1" /> Previous
          </Button>

          {getPageNumbers(safePage, safeTotalPages).map((item) =>
            typeof item === 'string' ? (
              <span key={item} className="px-1.5 text-xs text-muted-foreground select-none">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={disabled}
                aria-current={item === safePage ? 'page' : undefined}
                onClick={() => onPageChange(item)}
                className={`h-8 min-w-8 px-2.5 rounded-md text-xs font-medium border transition-colors ${
                  item === safePage
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-card text-foreground border-border hover:bg-muted'
                }`}
              >
                {item}
              </button>
            )
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canNext || disabled}
            onClick={() => onPageChange(Math.min(safeTotalPages, safePage + 1))}
          >
            Next <ChevronRight size={14} className="ml-1" />
          </Button>
        </div>
      )}
    </nav>
  );
}
