import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { ChevronLeft, ChevronRight, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import api from '../../lib/api';
import toast from 'react-hot-toast';

export default function Attendance() {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());

  const [employees, setEmployees] = useState([]);
  const [attendanceForDate, setAttendanceForDate] = useState({});
  const [monthlyStats, setMonthlyStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  useEffect(() => {
    fetchData();
  }, [selectedDate, currentMonth]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      // Fetch employees evaluated for the selectedDate status
      const empResp = await api.get(`/employees?date=${dateString}`);
      const emps = empResp.data;
      setEmployees(emps);

      // Fetch attendance for the specific selected date
      const dateResp = await api.get(`/attendance?date=${dateString}`);

      const dateMap = {};
      dateResp.data.forEach(record => {
        dateMap[record.employee_id] = record.status;
      });

      const startOfSelected = new Date(selectedDate);
      startOfSelected.setHours(0, 0, 0, 0);

      const getJoinedStart = (emp) => {
        if (!emp.joining_date) return null;
        const d = new Date(emp.joining_date);
        d.setHours(0, 0, 0, 0);
        return d;
      };

      const getEffectiveStatusAtDate = (statusHistory, targetDateObj) => {
        if (!statusHistory || statusHistory.length === 0) return 'ACTIVE';
        const endOfTargetDate = new Date(targetDateObj);
        endOfTargetDate.setHours(23, 59, 59, 999);

        const validHistory = statusHistory.filter(h => new Date(h.effectiveDate) <= endOfTargetDate);
        if (validHistory.length === 0) return 'ACTIVE';

        validHistory.sort((a, b) => {
          const dDiff = new Date(b.effectiveDate) - new Date(a.effectiveDate);
          if (dDiff !== 0) return dDiff;
          return new Date(b.created_at || b.effectiveDate) - new Date(a.created_at || a.effectiveDate);
        });

        return validHistory[0].status;
      };

      // Default to PRESENT for active joined employees if not explicitly set
      emps.forEach(emp => {
        const joinedStart = getJoinedStart(emp);
        const isBeforeJoining = joinedStart && startOfSelected < joinedStart;
        const isActiveOnDate = (emp.status || 'ACTIVE') === 'ACTIVE';

        if (!isBeforeJoining && isActiveOnDate && !dateMap[emp.id]) {
          dateMap[emp.id] = 'PRESENT';
        }
      });
      setAttendanceForDate(dateMap);

      // Calculate monthly stats by fetching the whole month
      const monthString = format(currentMonth, 'yyyy-MM');
      const monthResp = await api.get(`/attendance?month=${monthString}`);

      // Map fetched records by employee_id and date YYYY-MM-DD
      const recordsMap = {};
      monthResp.data.forEach(record => {
        if (!recordsMap[record.employee_id]) {
          recordsMap[record.employee_id] = {};
        }
        const dStr = format(new Date(record.date), 'yyyy-MM-dd');
        recordsMap[record.employee_id][dStr] = record.status;
      });

      const getDaysOfCurrentMonth = (dateObj) => {
        const year = dateObj.getFullYear();
        const month = dateObj.getMonth();
        const start = new Date(year, month, 1);
        const end = new Date(year, month + 1, 0);
        const days = [];
        let temp = new Date(start);
        while (temp <= end) {
          days.push(new Date(temp));
          temp.setDate(temp.getDate() + 1);
        }
        return days;
      };

      const daysInMonthList = getDaysOfCurrentMonth(currentMonth);
      const today = new Date();
      today.setHours(23, 59, 59, 999);

      const stats = {};
      emps.forEach(emp => {
        const joinedStart = getJoinedStart(emp);
        let present = 0, absent = 0, half = 0, leave = 0;

        daysInMonthList.forEach(day => {
          const dayStart = new Date(day);
          dayStart.setHours(0, 0, 0, 0);
          const isBeforeJoining = joinedStart && dayStart < joinedStart;
          const isFuture = day > today;
          const statusOnDay = getEffectiveStatusAtDate(emp.status_history, day);

          // Only count attendance if employee was ACTIVE on that date
          if (!isBeforeJoining && !isFuture && statusOnDay === 'ACTIVE') {
            const dStr = format(day, 'yyyy-MM-dd');
            const status = recordsMap[emp.id]?.[dStr];
            
            if (status === 'PRESENT') present++;
            else if (status === 'ABSENT') absent++;
            else if (status === 'HALF_DAY') half++;
            else if (status === 'OVERTIME') leave++;
            else if (!status) present++; // default active present
          }
        });

        stats[emp.id] = { present, absent, half, leave };
      });
      setMonthlyStats(stats);

    } catch (e) {
      console.error('fetch attendance error', e);
    } finally {
      setLoading(false);
    }
  };

  const markAttendance = (empId, status) => {
    setAttendanceForDate(prev => ({
      ...prev,
      [empId]: status
    }));
  };

  const handleMarkAll = (status) => {
    const nextMap = { ...attendanceForDate };
    const startOfSelected = new Date(selectedDate);
    startOfSelected.setHours(0, 0, 0, 0);

    employees.forEach(emp => {
      const joinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
      if (joinedDate) joinedDate.setHours(0,0,0,0);
      const isBeforeJoining = joinedDate && startOfSelected < joinedDate;
      const isActiveOnDate = (emp.status || 'ACTIVE') === 'ACTIVE';

      if (!isBeforeJoining && isActiveOnDate) {
        if (status === 'CLEAR') {
          delete nextMap[emp.id];
        } else {
          nextMap[emp.id] = status;
        }
      }
    });
    setAttendanceForDate(nextMap);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      const startOfSelected = new Date(selectedDate);
      startOfSelected.setHours(0, 0, 0, 0);
      const records = [];

      employees.forEach(emp => {
        const joinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
        if (joinedDate) joinedDate.setHours(0,0,0,0);
        const isBeforeJoining = joinedDate && startOfSelected < joinedDate;
        const isActiveOnDate = (emp.status || 'ACTIVE') === 'ACTIVE';

        if (!isBeforeJoining && isActiveOnDate) {
          const status = attendanceForDate[emp.id] || 'CLEAR';
          records.push({
            employee_id: emp.id,
            status,
            overtime_hours: 0,
            notes: ''
          });
        }
      });

      await api.post('/attendance/bulk', {
        date: dateString,
        records
      });

      toast.success('Attendance saved successfully');
      fetchData();
    } catch (e) {
      console.error(e);
      toast.error(e.response?.data?.error || 'Failed to save attendance');
    } finally {
      setSaving(false);
    }
  };

  const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1));
  const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1));

  const renderCalendar = () => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    const days = eachDayOfInterval({ start: startDate, end: endDate });

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-lg">{format(currentMonth, 'MMMM yyyy')}</h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" onClick={prevMonth}><ChevronLeft size={18} /></Button>
            <Button variant="ghost" size="icon" onClick={nextMonth}><ChevronRight size={18} /></Button>
          </div>
        </div>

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
                onClick={() => !isFuture && setSelectedDate(day)}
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
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Attendance</h1>
          <p className="text-sm text-muted-foreground">Manage and track daily employee logs</p>
        </div>
        <Button onClick={handleSave} disabled={saving || loading || selectedDate > todayEnd}>
          {saving ? 'Saving...' : 'Save Attendance'}
        </Button>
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
                <CardTitle className="text-xl">{format(selectedDate, 'EEEE, d MMM yyyy')}</CardTitle>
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
                ) : employees.length === 0 ? (
                  <div className="py-8 text-center text-muted-foreground">No employees found. Add employees first.</div>
                ) : (
                  employees.map(emp => {
                    const status = attendanceForDate[emp.id];
                    const joinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
                    const isBeforeJoining = joinedDate && selectedDate < new Date(joinedDate.setHours(0,0,0,0));
                    const empStatus = (emp.status || 'ACTIVE').toUpperCase();

                    return (
                      <div key={emp.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border last:border-0">
                        <div>
                          <p className="font-semibold text-foreground">{emp.name}</p>
                          <p className="text-xs text-muted-foreground">{emp.role || 'Employee'}</p>
                        </div>

                        {isBeforeJoining ? (
                          <div className="text-sm text-muted-foreground italic bg-slate-100 dark:bg-slate-900 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-800 w-fit">
                            Joined on {format(new Date(emp.joining_date), 'dd MMM yyyy')}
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
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => markAttendance(emp.id, 'PRESENT')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'PRESENT' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'PRESENT' ? { backgroundColor: '#10b981', borderColor: '#059669' } : {}}
                            >
                              Present
                            </button>
                            <button
                              onClick={() => markAttendance(emp.id, 'ABSENT')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'ABSENT' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'ABSENT' ? { backgroundColor: '#ef4444', borderColor: '#dc2626' } : {}}
                            >
                              Absent
                            </button>
                            <button
                              onClick={() => markAttendance(emp.id, 'HALF_DAY')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'HALF_DAY' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'HALF_DAY' ? { backgroundColor: '#f97316', borderColor: '#ea580c' } : {}}
                            >
                              Half Day
                            </button>
                            <button
                              onClick={() => markAttendance(emp.id, 'OVERTIME')}
                              className={`px-3 py-1 text-xs font-semibold rounded-full border transition-colors ${status === 'OVERTIME' ? 'text-white' : 'bg-transparent text-muted-foreground border-border hover:bg-muted'}`}
                              style={status === 'OVERTIME' ? { backgroundColor: '#3b82f6', borderColor: '#2563eb' } : {}}
                            >
                              Leave
                            </button>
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
              <CardTitle>Monthly summary — {format(currentMonth, 'MMMM')}</CardTitle>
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
                      <th className="px-4 py-3 font-medium">Leave</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {employees.map(emp => {
                      const stats = monthlyStats[emp.id] || { present: 0, absent: 0, half: 0, leave: 0 };
                      return (
                        <tr key={emp.id} className="hover:bg-muted/50 transition-colors">
                          <td className="px-4 py-3 font-medium flex items-center gap-2">
                            {emp.name}
                            {(emp.status || 'ACTIVE') === 'TERMINATED' && (
                              <span className="text-[10px] bg-red-100 text-red-800 px-1.5 py-0.5 rounded font-normal">Terminated</span>
                            )}
                            {(emp.status || 'ACTIVE') === 'ON_LEAVE' && (
                              <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-normal">On Leave</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-emerald-600 font-medium">{stats.present}</td>
                          <td className="px-4 py-3 text-red-600 font-medium">{stats.absent}</td>
                          <td className="px-4 py-3 text-orange-600 font-medium">{stats.half}</td>
                          <td className="px-4 py-3 text-blue-600 font-medium">{stats.leave}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

        </div>
      </div>
    </div>
  );
}
