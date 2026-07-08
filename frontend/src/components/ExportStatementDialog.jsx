import { FileSpreadsheet, Loader2 } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from './ui/Button';
import { Input, Label } from './ui/Input';
import { Modal } from './ui/Modal';
import api from '../lib/api';

const PERIOD_OPTIONS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'quarter', label: 'This Quarter' },
  { value: 'year', label: 'This Year' },
  { value: 'custom', label: 'Custom Date Range' }
];

/**
 * Modal that lets the user pick a statement period and downloads the
 * generated Excel statement from the given export endpoint
 * (e.g. /clients/:id/export or /vendors/:id/export).
 */
export default function ExportStatementDialog({ isOpen, onClose, exportPath }) {
  const [period, setPeriod] = useState('all');
  const [customRange, setCustomRange] = useState({ start: '', end: '' });
  const [generating, setGenerating] = useState(false);

  const handleGenerate = async () => {
    if (period === 'custom' && !customRange.start && !customRange.end) {
      toast.error('Please select a start or end date for the custom range');
      return;
    }
    if (period === 'custom' && customRange.start && customRange.end && customRange.start > customRange.end) {
      toast.error('Start date cannot be after end date');
      return;
    }

    setGenerating(true);
    try {
      // The backend renders Excel dates as calendar days in this timezone,
      // so the exported file matches what the browser shows on screen.
      const params = { period, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
      if (period === 'custom') {
        if (customRange.start) params.start = customRange.start;
        if (customRange.end) params.end = customRange.end;
      }

      const response = await api.get(exportPath, {
        params,
        responseType: 'blob'
      });

      // Pull the filename out of the Content-Disposition header
      const disposition = response.headers['content-disposition'] || '';
      const match = disposition.match(/filename="?([^";]+)"?/);
      const filename = match ? match[1] : 'Customer-Statement.xlsx';

      const url = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success('Statement exported successfully');
      onClose();
    } catch (error) {
      console.error('Failed to export statement', error);
      let message = 'Failed to export statement';
      // Error responses come back as blobs here; decode to read the message
      if (error.response?.data instanceof Blob) {
        try {
          message = JSON.parse(await error.response.data.text()).error || message;
        } catch { /* keep default message */ }
      }
      toast.error(message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Export Statement">
      <div className="space-y-5">
        <div className="space-y-3">
          <Label className="text-muted-foreground text-xs uppercase tracking-wider font-semibold">
            Statement Period
          </Label>
          <div className="space-y-1">
            {PERIOD_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors text-sm ${
                  period === option.value ? 'bg-primary/10 font-medium' : 'hover:bg-muted'
                }`}
              >
                <input
                  type="radio"
                  name="statement-period"
                  value={option.value}
                  checked={period === option.value}
                  onChange={() => setPeriod(option.value)}
                  className="accent-primary"
                />
                {option.label}
              </label>
            ))}
          </div>
        </div>

        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border border-border bg-muted/30">
            <div className="space-y-2">
              <Label htmlFor="export-start">Start Date</Label>
              <Input
                id="export-start"
                type="date"
                value={customRange.start}
                onChange={(e) => setCustomRange({ ...customRange, start: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="export-end">End Date</Label>
              <Input
                id="export-end"
                type="date"
                value={customRange.end}
                onChange={(e) => setCustomRange({ ...customRange, end: e.target.value })}
              />
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={generating}>
            Cancel
          </Button>
          <Button onClick={handleGenerate} disabled={generating}>
            {generating
              ? <Loader2 size={16} className="mr-1.5 animate-spin" />
              : <FileSpreadsheet size={16} className="mr-1.5" />}
            {generating ? 'Generating...' : 'Generate Excel'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
