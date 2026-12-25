import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { AlertTriangle, CalendarRange, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Input, Label } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import api from '../../lib/api';
import { isValidDecimalInput } from '../../utils/amount';
import { formatDate } from '../../utils/date';
import {
  getEffectiveStatusAtDate,
  isEmployeeVisibleInMonth,
  toLocalDayKey,
  toUtcDayKey
} from '../../utils/employeeStatus';

const MONTH_OPTIONS = [
  { value: 0, label: 'January' },
  { value: 1, label: 'February' },
  { value: 2, label: 'March' },
  { value: 3, label: 'April' },
  { value: 4, label: 'May' },
  { value: 5, label: 'June' },
  { value: 6, label: 'July' },
  { value: 7, label: 'August' },
  { value: 8, label: 'September' },
  { value: 9, label: 'October' },
  { value: 10, label: 'November' },
  { value: 11, label: 'December' },
];

const WEEKDAY_OPTIONS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

const BULK_STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'Present', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
  { value: 'ABSENT', label: 'Absent', activeClass: 'bg-red-600 text-white border-red-600' },
  { value: 'HALF_DAY', label: 'Half Day', activeClass: 'bg-amber-600 text-white border-amber-600' },
  { value: 'CLEAR', label: 'Clear / Unmark', activeClass: 'bg-slate-700 text-white border-slate-700' },
];

function computeLocalDateRangePreview({ startDate, endDate, todayStr, joiningDayKey, skipWeekdays }) {
  if (!startDate || !endDate || startDate > endDate) return null;
  const effStart = joiningDayKey && joiningDayKey > startDate ? joiningDayKey : startDate;
  const effEnd = endDate > todayStr ? todayStr : endDate;
  if (effStart > effEnd) {
    return { totalDays: 0, targetDays: 0, skippedWeekdays: 0, clampedByJoining: Boolean(joiningDayKey && joiningDayKey > startDate) };
  }
  const [sy, sm, sd] = effStart.split('-').map(Number);
  const [ey, em, ed] = effEnd.split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const skipSet = new Set(skipWeekdays);
  let totalDays = 0;
  let skippedWeekdaysCount = 0;
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    totalDays += 1;
    if (skipSet.has(cursor.getUTCDay())) {
      skippedWeekdaysCount += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return {
    totalDays,
    targetDays: totalDays - skippedWeekdaysCount,
    skippedWeekdays: skippedWeekdaysCount,
    clampedByJoining: Boolean(joiningDayKey && joiningDayKey > startDate),
    effStart,
    effEnd,
  };
}

export default function Attendance() {
  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDate, setSelectedDate] = useState(() => new Date());

  const [employees, setEmployees] = useState([]);
  const [monthRecordsByDay, setMonthRecordsByDay] = useState({});
  const [loadedMonthKey, setLoadedMonthKey] = useState('');
  const [attendanceForDate, setAttendanceForDate] = useState({});
  const [overtimeForDate, setOvertimeForDate] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const todayStr = toLocalDayKey(new Date());
  const currentMonthKey = format(currentMonth, 'yyyy-MM');
  const selectedDayKey = format(selectedDate, 'yyyy-MM-dd');
  const isMonthReady = !loading && loadedMonthKey === currentMonthKey;

  const [isBulkFillOpen, setIsBulkFillOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    employee_id: '',
    start_date: '',
    end_date: todayStr,
    status: 'PRESENT',
    skip_weekdays: [],
    overwrite_existing: false,
  });

  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const fetchMonthData = async (monthString = currentMonthKey) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setAttendanceForDate({});
    setOvertimeForDate({});

    try {
      const resp = await api.get(`/attendance/month-data?month=${monthString}`);
      if (seq !== fetchSeqRef.current) return;

      const emps = resp.data?.employees || [];
      const recs = resp.data?.records || [];

      const byDay = {};
      for (const record of recs) {
        const dStr = toUtcDayKey(record.date);
        if (!dStr) continue;
        if (!byDay[dStr]) byDay[dStr] = {};
        byDay[dStr][record.employee_id] = {
          status: record.status,
          overtime_hours: Number(record.overtime_hours || 0),
          notes: record.notes ?? null,
        };
      }

      setEmployees(emps);
      setMonthRecordsByDay(byDay);
      setLoadedMonthKey(monthString);
    } catch (e) {
      if (seq !== fetchSeqRef.current) return;
      console.error('fetch attendance error', e);
      toast.error(e.response?.data?.error || 'Failed to load attendance data');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  // Only fetch from backend when the active month changes (day clicks inside the same month are 0ms instant!)
  useEffect(() => {
    fetchMonthData(currentMonthKey);
  }, [currentMonthKey]);

  // Synchronously populate daily buttons whenever selectedDayKey or monthRecordsByDay changes
  useEffect(() => {
    if (loadedMonthKey !== currentMonthKey) {
      setAttendanceForDate({});
      setOvertimeForDate({});
      return;
    }
    const dayMap = monthRecordsByDay[selectedDayKey] || {};
    const nextAtt = {};
    const nextOt = {};
    Object.entries(dayMap).forEach(([empId, rec]) => {
      nextAtt[empId] = rec.status;
      if (rec.status === 'OVERTIME' && rec.overtime_hours > 0) {
        nextOt[empId] = String(rec.overtime_hours);
      }
    });
    setAttendanceForDate(nextAtt);
    setOvertimeForDate(nextOt);
  }, [selectedDayKey, monthRecordsByDay, loadedMonthKey, currentMonthKey]);

  // Derive monthly summary purely from loaded month records (zero drift, always matches calendar month)
  const monthlyStats = useMemo(() => {
    if (loadedMonthKey !== currentMonthKey) return {};
    const year = currentMonth.getFullYear();
    const monthIdx = currentMonth.getMonth();
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const todayKey = toLocalDayKey(new Date());

    const stats = {};
    for (const emp of employees) {
      const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;
      let present = 0, absent = 0, half = 0, overtimeHours = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const dStr = `${currentMonthKey}-${String(d).padStart(2, '0')}`;
        const isBeforeJoining = Boolean(joinKey && dStr < joinKey);
        const isFuture = dStr > todayKey;
        if (isBeforeJoining || isFuture) continue;

        const statusOnDay = getEffectiveStatusAtDate(emp.status_history, dStr);
        if (statusOnDay === 'TERMINATED') continue;

        const rec = monthRecordsByDay[dStr]?.[emp.id];
        if (rec) {
          if (rec.status === 'PRESENT') {
            present++;
          } else if (rec.status === 'OVERTIME') {
            present++;
            if (rec.overtime_hours > 0) {
              overtimeHours = Math.round((overtimeHours + rec.overtime_hours) * 100) / 100;
            }
          } else if (rec.status === 'ABSENT') {
            absent++;
          } else if (rec.status === 'HALF_DAY') {
            half++;
          }
        } else if (statusOnDay === 'ON_LEAVE') {
          absent++;
        }
      }

      stats[emp.id] = { present, absent, half, overtimeHours };
    }
    return stats;
  }, [employees, monthRecordsByDay, currentMonth, currentMonthKey, loadedMonthKey]);

  const markAttendance = (empId, status) => {
    const isAlreadySelected = attendanceForDate[empId] === status;
    setAttendanceForDate(prev => {
      const next = { ...prev };
      if (isAlreadySelected) {
        delete next[empId];
      } else {
        next[empId] = status;
      }
      return next;
    });
    if (isAlreadySelected || status !== 'OVERTIME') {
      setOvertimeForDate(prev => {
        if (!(empId in prev)) return prev;
        const next = { ...prev };
        delete next[empId];
        return next;
      });
    } else if (status === 'OVERTIME') {
      const savedOt = Number(monthRecordsByDay[selectedDayKey]?.[empId]?.overtime_hours || 0);
      if (savedOt > 0) {
        setOvertimeForDate(prev => (prev[empId] ? prev : { ...prev, [empId]: String(savedOt) }));
      }
    }
  };

  const handleOvertimeHoursChange = (empId, rawValue) => {
    if (!isValidDecimalInput(rawValue)) return;
    setOvertimeForDate(prev => ({
      ...prev,
      [empId]: rawValue
    }));
  };

  const handleMarkAll = (status) => {
    if (!isMonthReady) return;
    const nextMap = { ...attendanceForDate };
    const nextOtMap = { ...overtimeForDate };

    employees.forEach(emp => {
      const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;
      const isBeforeJoining = Boolean(joinKey && selectedDayKey < joinKey);
      const isActiveOnDate = getEffectiveStatusAtDate(emp.status_history, selectedDayKey) === 'ACTIVE';

      if (!isBeforeJoining && isActiveOnDate) {
        if (status === 'CLEAR') {
          delete nextMap[emp.id];
        } else {
          nextMap[emp.id] = status;
        }
        delete nextOtMap[emp.id];
      }
    });
    setAttendanceForDate(nextMap);
    setOvertimeForDate(nextOtMap);
  };

  const handleSave = async () => {
    if (!isMonthReady || savingRef.current || saving) return;
    const savedDayMap = monthRecordsByDay[selectedDayKey] || {};
    const changedRecords = [];

    for (const emp of employees) {
      const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;
      const isBeforeJoining = Boolean(joinKey && selectedDayKey < joinKey);
      const isActiveOnDate = getEffectiveStatusAtDate(emp.status_history, selectedDayKey) === 'ACTIVE';

      if (!isBeforeJoining && isActiveOnDate) {
        const origRec = savedDayMap[emp.id] || null;
        const origStatus = origRec?.status || 'CLEAR';
        const origOt = origRec?.status === 'OVERTIME' ? Number(origRec.overtime_hours || 0) : 0;
        const nextStatus = attendanceForDate[emp.id] || 'CLEAR';

        if (nextStatus === 'OVERTIME') {
          const parsedHours = parseFloat(overtimeForDate[emp.id]);
          if (!Number.isFinite(parsedHours) || parsedHours <= 0 || parsedHours > 24) {
            toast.error(`Please enter valid overtime hours (greater than 0 and up to 24) for ${emp.name}`);
            return;
          }
          const nextOt = Math.round(parsedHours * 100) / 100;
          if (origStatus !== 'OVERTIME' || nextOt !== origOt) {
            changedRecords.push({
              employee_id: emp.id,
              status: 'OVERTIME',
              overtime_hours: nextOt,
            });
          }
        } else if (nextStatus === 'CLEAR') {
          if (origStatus !== 'CLEAR') {
            changedRecords.push({
              employee_id: emp.id,
              status: 'CLEAR',
            });
          }
        } else if (nextStatus !== origStatus) {
          changedRecords.push({
            employee_id: emp.id,
            status: nextStatus,
          });
        }
      }
    }

    if (changedRecords.length === 0) {
      toast('No attendance changes to save');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const resp = await api.post('/attendance/bulk', {
        date: selectedDayKey,
        records: changedRecords
      });

      const savedByEmp = new Map(
        (resp.data?.records || []).map((row) => [row.employee_id, row])
      );

      // Immediately reflect saved changes in local month cache while preserving notes/overtime
      setMonthRecordsByDay((prev) => {
        const nextDayMap = { ...(prev[selectedDayKey] || {}) };
        for (const rec of changedRecords) {
          if (rec.status === 'CLEAR') {
            delete nextDayMap[rec.employee_id];
          } else {
            const serverRow = savedByEmp.get(rec.employee_id);
            const prevRow = nextDayMap[rec.employee_id];
            nextDayMap[rec.employee_id] = {
              status: serverRow?.status ?? rec.status,
              overtime_hours:
                serverRow !== undefined
                  ? Number(serverRow.overtime_hours || 0)
                  : rec.overtime_hours !== undefined
                    ? Number(rec.overtime_hours || 0)
                    : Number(prevRow?.overtime_hours || 0),
              notes:
                serverRow !== undefined
                  ? (serverRow.notes ?? null)
                  : (prevRow?.notes ?? null),
            };
          }
        }
        return { ...prev, [selectedDayKey]: nextDayMap };
      });

      toast.success('Attendance saved successfully');
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to save attendance');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const nextMonth = () => {
    const next = addMonths(currentMonth, 1);
    jumpToMonthYear(next.getFullYear(), next.getMonth());
  };
  const prevMonth = () => {
    const prev = subMonths(currentMonth, 1);
    jumpToMonthYear(prev.getFullYear(), prev.getMonth());
  };

  const openBulkFillModal = () => {
    const mStart = format(startOfMonth(currentMonth), 'yyyy-MM-dd');
    const mEndRaw = format(endOfMonth(currentMonth), 'yyyy-MM-dd');
    const mEnd = mEndRaw > todayStr ? todayStr : mEndRaw;
    setBulkForm({
      employee_id: '',
      start_date: mStart > todayStr ? todayStr : mStart,
      end_date: mEnd,
      status: 'PRESENT',
      skip_weekdays: [],
      overwrite_existing: false,
    });
    setIsBulkFillOpen(true);
  };

  const selectedBulkEmployee = useMemo(
    () => (!bulkForm.employee_id || bulkForm.employee_id === 'ALL' ? null : employees.find((e) => e.id === bulkForm.employee_id) || null),
    [employees, bulkForm.employee_id]
  );

  const selectedBulkJoinKey = selectedBulkEmployee?.joining_date
    ? toUtcDayKey(selectedBulkEmployee.joining_date)
    : null;

  const applyBulkQuickRange = (preset) => {
    const now = new Date();
    if (preset === 'this_month') {
      const mStart = format(startOfMonth(now), 'yyyy-MM-dd');
      setBulkForm((prev) => ({ ...prev, start_date: mStart, end_date: todayStr }));
    } else if (preset === 'last_month') {
      const lastM = subMonths(now, 1);
      setBulkForm((prev) => ({
        ...prev,
        start_date: format(startOfMonth(lastM), 'yyyy-MM-dd'),
        end_date: format(endOfMonth(lastM), 'yyyy-MM-dd'),
      }));
    } else if (preset === 'this_fy') {
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      setBulkForm((prev) => ({
        ...prev,
        start_date: `${fyStartYear}-04-01`,
        end_date: todayStr,
      }));
    } else if (preset === 'since_joining' && selectedBulkJoinKey) {
      setBulkForm((prev) => ({
        ...prev,
        start_date: selectedBulkJoinKey,
        end_date: todayStr,
      }));
    }
  };

  const toggleBulkSkipWeekday = (dayIdx) => {
    setBulkForm((prev) => {
      const exists = prev.skip_weekdays.includes(dayIdx);
      return {
        ...prev,
        skip_weekdays: exists
          ? prev.skip_weekdays.filter((d) => d !== dayIdx)
          : [...prev.skip_weekdays, dayIdx].sort((a, b) => a - b),
      };
    });
  };

  const bulkPreview = useMemo(
    () =>
      computeLocalDateRangePreview({
        startDate: bulkForm.start_date,
        endDate: bulkForm.end_date,
        todayStr,
        joiningDayKey: selectedBulkJoinKey,
        skipWeekdays: bulkForm.skip_weekdays,
      }),
    [bulkForm.start_date, bulkForm.end_date, todayStr, selectedBulkJoinKey, bulkForm.skip_weekdays]
  );

  const handleBulkFillSubmit = async (e) => {
    e.preventDefault();
    if (!bulkForm.employee_id) {
      toast.error('Please select an employee');
      return;
    }
    if (!bulkForm.start_date || !bulkForm.end_date) {
      toast.error('Please select both From Date and To Date');
      return;
    }
    if (bulkForm.start_date > bulkForm.end_date) {
      toast.error('From Date cannot be after To Date');
      return;
    }
    if (bulkForm.start_date > todayStr) {
      toast.error('Cannot fill attendance for future dates');
      return;
    }

    setBulkSubmitting(true);
    try {
      const resp = await api.post('/attendance/bulk-range', {
        employee_id: bulkForm.employee_id,
        start_date: bulkForm.start_date,
        end_date: bulkForm.end_date,
        status: bulkForm.status,
        skip_weekdays: bulkForm.skip_weekdays,
        overwrite_existing: bulkForm.overwrite_existing,
      });

      const s = resp.data?.stats;
      const skippedParts = [];
      if (s?.skippedWeekdays) skippedParts.push(`${s.skippedWeekdays} off-day(s)`);
      if (s?.skippedExisting) skippedParts.push(`${s.skippedExisting} already marked`);
      if (s?.skippedStatus) skippedParts.push(`${s.skippedStatus} leave/terminated`);
      if (s?.skippedBeforeJoining) skippedParts.push(`${s.skippedBeforeJoining} before joining`);
      const suffix = skippedParts.length > 0 ? ` (skipped ${skippedParts.join(', ')})` : '';
      toast.success(`${resp.data?.message || 'Bulk attendance updated'}${suffix}`, { duration: 5000 });
      setIsBulkFillOpen(false);
      fetchMonthData(currentMonthKey);
    } catch (err) {
      console.error('Bulk fill attendance error', err);
      toast.error(err.response?.data?.error || 'Failed to bulk fill attendance');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const dailyEmployees = useMemo(
    () => employees.filter(emp => isEmployeeVisibleInMonth(emp, selectedDate)),
    [employees, selectedDate]
  );

  const monthlyEmployees = useMemo(
    () => employees.filter((emp) => isEmployeeVisibleInMonth(emp, currentMonth)),
    [employees, currentMonth]
  );

  const monthBadgeRefDate = useMemo(() => {
    const monthEnd = endOfMonth(currentMonth);
    const nowEnd = new Date();
    nowEnd.setHours(23, 59, 59, 999);
    return monthEnd > nowEnd ? nowEnd : monthEnd;
  }, [currentMonth]);

  const yearOptions = useMemo(() => {
    const nowYear = new Date().getFullYear();
    let minYear = nowYear - 10;
    for (const emp of employees) {
      const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;
      if (joinKey) {
        const y = Number(joinKey.slice(0, 4));
        if (Number.isFinite(y) && y < minYear) minYear = y;
      }
    }
    const viewingYear = currentMonth.getFullYear();
    if (viewingYear < minYear) minYear = viewingYear;
    const years = [];
    for (let y = nowYear; y >= minYear; y--) {
      years.push(y);
    }
    return years;
  }, [employees, currentMonth]);

  const jumpToMonthYear = (targetYear, targetMonthIdx) => {
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth();
    let y = Number(targetYear);
    let m = Number(targetMonthIdx);
    if (y > nowYear || (y === nowYear && m > nowMonth)) {
      y = nowYear;
      m = nowMonth;
    }
    const nextMonthStart = new Date(y, m, 1);
    const maxDay = new Date(y, m + 1, 0).getDate();
    let nextDay = Math.min(selectedDate.getDate(), maxDay);
    if (y === nowYear && m === nowMonth && nextDay > now.getDate()) {
      nextDay = now.getDate();
    }
    setCurrentMonth(nextMonthStart);
    setSelectedDate(new Date(y, m, nextDay));
  };

  const jumpToToday = () => {
    const now = new Date();
    setCurrentMonth(startOfMonth(now));
    setSelectedDate(now);
  };

  const renderCalendar = () => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);
    const now = new Date();
    const isAtCurrentMonth =
      currentMonth.getFullYear() === now.getFullYear() &&
      currentMonth.getMonth() === now.getMonth();
    const viewingYear = currentMonth.getFullYear();
    const viewingMonth = currentMonth.getMonth();

    const days = eachDayOfInterval({ start: startDate, end: endDate });

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-[165px]">
            <select
              aria-label="Select month"
              value={viewingMonth}
              onChange={(e) => jumpToMonthYear(viewingYear, Number(e.target.value))}
              className="h-8 flex-1 min-w-0 rounded-md border border-border bg-background px-2 text-xs sm:text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => {
                const disabled = viewingYear === now.getFullYear() && m.value > now.getMonth();
                return (
                  <option key={m.value} value={m.value} disabled={disabled}>
                    {m.label}
                  </option>
                );
              })}
            </select>
            <select
              aria-label="Select year"
              value={viewingYear}
              onChange={(e) => jumpToMonthYear(Number(e.target.value), viewingMonth)}
              className="h-8 w-[72px] shrink-0 rounded-md border border-border bg-background px-1.5 text-xs sm:text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={prevMonth} title="Previous month">
              <ChevronLeft size={18} />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={nextMonth} disabled={isAtCurrentMonth} title="Next month">
              <ChevronRight size={18} />
            </Button>
          </div>
        </div>
        {!isAtCurrentMonth && (
          <div className="flex justify-end -mt-2">
            <button
              type="button"
              onClick={jumpToToday}
              className="text-xs font-medium text-primary hover:underline"
            >
              Jump to Today ({format(now, 'dd/MM/yyyy')})
            </button>
          </div>
        )}

        <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-foreground uppercase py-2 border-b">
          <div>Su</div><div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-sm">
          {days.map((day, idx) => {
            const isCurrentMonth = isSameDay(day, currentMonth) || day.getMonth() === currentMonth.getMonth();
            const isSelected = isSameDay(day, selectedDate);
            const isFuture = day > todayEnd;

            return (
              <div
                key={idx}
                onClick={() => {
                  if (isFuture) return;
                  setSelectedDate(day);
                  if (day.getMonth() !== currentMonth.getMonth() || day.getFullYear() !== currentMonth.getFullYear()) {
                    setCurrentMonth(startOfMonth(day));
                  }
                }}
                className={`
                  p-2 rounded-md cursor-pointer transition-colors flex items-center justify-center font-medium
                  ${isSelected ? 'bg-primary text-primary-foreground font-bold shadow-sm' : 'hover:bg-muted'}
                  ${isFuture ? 'opacity-40 cursor-not-allowed' : ''}
                  ${!isCurrentMonth && !isFuture ? 'text-muted-foreground opacity-50' : ''}
                `}
                style={isSelected ? { backgroundColor: 'hsl(var(--primary))' } : {}}
              >
                {format(day, 'd')}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Attendance</h1>
          <p className="text-sm text-muted-foreground">Manage and track daily employee logs</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={openBulkFillModal} disabled={loading || employees.length === 0}>
            <CalendarRange size={16} className="mr-1.5" /> Bulk Fill Attendance
          </Button>
          <Button onClick={handleSave} disabled={saving || !isMonthReady || selectedDate > todayEnd}>
            {saving ? 'Saving...' : 'Save Attendance'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">

        {/* Left Col - Calendar */}
        <div className="md:col-span-4 space-y-6">
          <Card>
            <CardContent className="pt-6">
              {renderCalendar()}
            </CardContent>
          </Card>
        </div>

        {/* Right Col - List & Summary */}
        <div className="md:col-span-8 space-y-6">

          <Card>
            <CardHeader className="pb-3 border-b">
              <div className="flex justify-between items-center">
                <CardTitle className="text-xl">{format(selectedDate, 'EEEE, dd/MM/yyyy')}</CardTitle>
                {selectedDate <= todayEnd && (
                  <div className="space-x-2">
                    <Button variant="outline" size="sm" onClick={() => handleMarkAll('PRESENT')}>All Present</Button>
                    <Button variant="outline" size="sm" onClick={() => handleMarkAll('ABSENT')}>All Absent</Button>
                    <Button variant="outline" size="sm" onClick={() => handleMarkAll('CLEAR')}>Clear</Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="divide-y max-h-[400px] overflow-y-auto pr-2">
                {selectedDate > todayEnd ? (
                  <div className="py-8 text-center text-muted-foreground font-medium italic">
                    Cannot record or modify attendance for future dates.
                  </div>
                ) : !isMonthReady ? (
                  <div className="py-8 text-center text-muted-foreground">
                    Loading attendance for {format(currentMonth, 'MMMM yyyy')}…
                  </div>
                ) : dailyEmployees.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground">
                    {employees.length === 0
                      ? 'No employees found. Add employees first.'
                      : `No active employees in ${format(selectedDate, 'MMMM yyyy')}.`}
                  </div>
                ) : (
                  dailyEmployees.map(emp => {
                    const status = attendanceForDate[emp.id];
                    const joinKey = emp.joining_date ? toUtcDayKey(emp.joining_date) : null;
                    const isBeforeJoining = Boolean(joinKey && selectedDayKey < joinKey);
                    const empStatus = getEffectiveStatusAtDate(emp.status_history, selectedDayKey);

                    return (
                      <div key={emp.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border last:border-0">
                        <div>
                          <p className="font-semibold text-foreground">{emp.name}</p>
                          <p className="text-xs text-muted-foreground">{emp.role || 'Employee'}</p>
                        </div>

                        {isBeforeJoining ? (
                          <div className="text-sm text-muted-foreground italic bg-slate-100 dark:bg-slate-900 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-800 w-fit">
                            Joined on {format(new Date(emp.joining_date), 'dd/MM/yyyy')}
                          </div>
                        ) : empStatus === 'TERMINATED' ? (
                          <div className="text-xs text-red-700 font-semibold bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-1.5 rounded-full flex items-center gap-1.5 w-fit">
                            <span className="w-2 h-2 rounded-full bg-red-500"></span> Employee Terminated
                          </div>
                        ) : empStatus === 'ON_LEAVE' ? (
                          <div className="text-xs text-amber-800 font-semibold bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-1.5 rounded-full flex items-center gap-1.5 w-fit">
                            <span className="w-2 h-2 rounded-full bg-amber-500"></span> Employee on Leave
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => markAttendance(emp.id, 'PRESENT')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'PRESENT' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'PRESENT' ? { backgroundColor: '#10b981', borderColor: '#059669' } : {}}
                            >
                              Present
                            </button>
                            <button
                              type="button"
                              onClick={() => markAttendance(emp.id, 'ABSENT')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'ABSENT' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'ABSENT' ? { backgroundColor: '#ef4444', borderColor: '#dc2626' } : {}}
                            >
                              Absent
                            </button>
                            <button
                              type="button"
                              onClick={() => markAttendance(emp.id, 'HALF_DAY')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'HALF_DAY' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'HALF_DAY' ? { backgroundColor: '#f97316', borderColor: '#ea580c' } : {}}
                            >
                              Half Day
                            </button>
                            <button
                              type="button"
                              onClick={() => markAttendance(emp.id, 'OVERTIME')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'OVERTIME' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'OVERTIME' ? { backgroundColor: '#3b82f6', borderColor: '#2563eb' } : {}}
                            >
                              Overtime
                            </button>
                            {status === 'OVERTIME' && (
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0.5"
                                  max="24"
                                  aria-label={`Overtime hours for ${emp.name}`}
                                  placeholder="OT hrs"
                                  value={overtimeForDate[emp.id] ?? ''}
                                  onChange={(e) => handleOvertimeHoursChange(emp.id, e.target.value)}
                                  className="h-7 w-20 rounded-md border border-blue-300 bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                                />
                                <span className="text-xs text-muted-foreground">hrs</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Monthly summary — {format(currentMonth, 'MMMM yyyy')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border border-border w-full">
                <table className="w-full text-sm text-left min-w-[500px] sm:min-w-0">
                  <thead className="bg-muted/50 text-xs uppercase border-b border-border">
                    <tr>
                      <th className="px-4 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Present</th>
                      <th className="px-4 py-3 font-medium">Absent</th>
                      <th className="px-4 py-3 font-medium">Half</th>
                      <th className="px-4 py-3 font-medium">Overtime (hrs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {!isMonthReady ? (
                      <tr>
                        <td colSpan="5" className="px-4 py-6 text-center text-muted-foreground">
                          Loading {format(currentMonth, 'MMMM yyyy')} summary…
                        </td>
                      </tr>
                    ) : monthlyEmployees.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="px-4 py-6 text-center text-muted-foreground">
                          No active employees in {format(currentMonth, 'MMMM yyyy')}.
                        </td>
                      </tr>
                    ) : (
                      monthlyEmployees.map(emp => {
                        const stats = monthlyStats[emp.id] || { present: 0, absent: 0, half: 0, overtimeHours: 0 };
                        const monthStatus = getEffectiveStatusAtDate(emp.status_history, monthBadgeRefDate);
                        return (
                          <tr key={emp.id} className="hover:bg-muted/50 transition-colors">
                            <td className="px-4 py-3 font-medium flex items-center gap-2">
                              {emp.name}
                              {monthStatus === 'TERMINATED' && (
                                <span className="text-[10px] bg-red-100 text-red-800 px-1.5 py-0.5 rounded font-normal">Terminated</span>
                              )}
                              {monthStatus === 'ON_LEAVE' && (
                                <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-normal">On Leave</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-emerald-600 font-medium">{stats.present}</td>
                            <td className="px-4 py-3 text-red-600 font-medium">{stats.absent}</td>
                            <td className="px-4 py-3 text-orange-600 font-medium">{stats.half}</td>
                            <td className="px-4 py-3 text-blue-600 font-medium">
                              {stats.overtimeHours > 0 ? `${stats.overtimeHours} hrs` : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      <Modal
        isOpen={isBulkFillOpen}
        onClose={() => !bulkSubmitting && setIsBulkFillOpen(false)}
        title="Bulk Fill Attendance"
      >
        <form onSubmit={handleBulkFillSubmit} className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Quickly fill or clear attendance across a date range (months or years) in one step. Future dates, pre-joining dates, and On Leave / Terminated days are skipped automatically.
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="bulk-employee">Employee</Label>
            <select
              id="bulk-employee"
              required
              value={bulkForm.employee_id}
              onChange={(e) => setBulkForm((prev) => ({ ...prev, employee_id: e.target.value }))}
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="" disabled>-- Select Employee --</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                  {emp.role ? ` — ${emp.role}` : ''}
                  {emp.joining_date ? ` (Joined ${formatDate(emp.joining_date)})` : ''}
                </option>
              ))}
              <option value="ALL">All Active Employees ({employees.length})</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <Label>Date Range</Label>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => applyBulkQuickRange('this_month')}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-border bg-muted/40 hover:bg-muted text-foreground"
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => applyBulkQuickRange('last_month')}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-border bg-muted/40 hover:bg-muted text-foreground"
                >
                  Last Month
                </button>
                <button
                  type="button"
                  onClick={() => applyBulkQuickRange('this_fy')}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-border bg-muted/40 hover:bg-muted text-foreground"
                >
                  This FY
                </button>
                {selectedBulkJoinKey && (
                  <button
                    type="button"
                    onClick={() => applyBulkQuickRange('since_joining')}
                    className="px-2 py-0.5 text-[11px] font-medium rounded border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary"
                  >
                    Since Joining ({formatDate(selectedBulkJoinKey)})
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="bulk-start-date" className="text-xs text-muted-foreground">From Date</Label>
                <Input
                  id="bulk-start-date"
                  type="date"
                  max={todayStr}
                  required
                  value={bulkForm.start_date}
                  onChange={(e) => setBulkForm((prev) => ({ ...prev, start_date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bulk-end-date" className="text-xs text-muted-foreground">To Date</Label>
                <Input
                  id="bulk-end-date"
                  type="date"
                  max={todayStr}
                  required
                  value={bulkForm.end_date}
                  onChange={(e) => setBulkForm((prev) => ({ ...prev, end_date: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Action / Status</Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {BULK_STATUS_OPTIONS.map((opt) => {
                const active = bulkForm.status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBulkForm((prev) => ({ ...prev, status: opt.value }))}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                      active
                        ? opt.activeClass
                        : 'bg-background border-border text-foreground hover:bg-muted'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Skip Weekly Off Days (optional)</Label>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAY_OPTIONS.map((wd) => {
                const skipped = bulkForm.skip_weekdays.includes(wd.value);
                return (
                  <button
                    key={wd.value}
                    type="button"
                    onClick={() => toggleBulkSkipWeekday(wd.value)}
                    className={`py-1.5 rounded-md border text-xs font-medium transition-colors ${
                      skipped
                        ? 'bg-primary/15 border-primary text-primary font-semibold'
                        : 'bg-background border-border text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {wd.label}
                  </button>
                );
              })}
            </div>
          </div>

          {bulkForm.status !== 'CLEAR' && (
            <div className="space-y-2">
              <Label>Existing Records in Range</Label>
              <div className="space-y-1.5">
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border bg-muted/30 cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="bulk-overwrite"
                    checked={!bulkForm.overwrite_existing}
                    onChange={() => setBulkForm((prev) => ({ ...prev, overwrite_existing: false }))}
                    className="mt-0.5 accent-primary"
                  />
                  <span>
                    <strong className="text-foreground block">Only fill unmarked days (Recommended)</strong>
                    <span className="text-muted-foreground">Keeps any Absent, Half Day, or Overtime days you already marked.</span>
                  </span>
                </label>
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border bg-muted/30 cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="bulk-overwrite"
                    checked={bulkForm.overwrite_existing}
                    onChange={() => setBulkForm((prev) => ({ ...prev, overwrite_existing: true }))}
                    className="mt-0.5 accent-primary"
                  />
                  <span>
                    <strong className="text-foreground block">Overwrite existing attendance</strong>
                    <span className="text-muted-foreground">Replaces all marked days in this range with the selected status.</span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {bulkPreview && (
            <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Target days per employee:</span>
                <strong className="text-foreground">
                  {bulkPreview.targetDays.toLocaleString('en-IN')} day{bulkPreview.targetDays === 1 ? '' : 's'}
                </strong>
              </div>
              {bulkPreview.skippedWeekdays > 0 && (
                <div className="text-muted-foreground">
                  Skipping {bulkPreview.skippedWeekdays.toLocaleString('en-IN')} selected weekly-off day(s).
                </div>
              )}
              {bulkPreview.clampedByJoining && (
                <div className="text-muted-foreground">
                  Starts from joining date ({formatDate(selectedBulkJoinKey)}).
                </div>
              )}
            </div>
          )}

          {(bulkForm.status === 'CLEAR' || bulkForm.overwrite_existing) && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>
                {bulkForm.status === 'CLEAR'
                  ? 'This will remove all existing attendance records in the selected date range.'
                  : 'Overwrite is enabled: existing Absent, Half Day, and Overtime records in this range will be replaced.'}
              </span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsBulkFillOpen(false)}
              disabled={bulkSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={bulkSubmitting || !bulkForm.employee_id || !bulkPreview || bulkPreview.targetDays === 0}
              variant={bulkForm.status === 'CLEAR' ? 'destructive' : 'default'}
            >
              {bulkSubmitting ? (
                <>
                  <Loader2 size={15} className="mr-1.5 animate-spin" />
                  Applying...
                </>
              ) : bulkForm.status === 'CLEAR' ? (
                'Clear Attendance'
              ) : (
                'Apply Bulk Fill'
              )}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
