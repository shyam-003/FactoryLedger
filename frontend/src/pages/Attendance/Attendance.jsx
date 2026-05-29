import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import api from '../../lib/api';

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
      // Fetch all employees
      const empResp = await api.get('/employees');
      const emps = empResp.data;
      setEmployees(emps);

      // Fetch attendance for the specific selected date
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      const dateResp = await api.get(`/attendance?date=${dateString}`);

      const dateMap = {};
      dateResp.data.forEach(record => {
        dateMap[record.employee_id] = record.status;
      });

      // Default to PRESENT for all joined employees if not explicitly set
      emps.forEach(emp => {
        const joinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
        const isBeforeJoining = joinedDate && selectedDate < new Date(joinedDate.setHours(0,0,0,0));
        
        if (!isBeforeJoining && !dateMap[emp.id]) {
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
        const empJoinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
        let present = 0, absent = 0, half = 0, leave = 0;

        daysInMonthList.forEach(day => {
          const isBeforeJoining = empJoinedDate && day < new Date(empJoinedDate.getFullYear(), empJoinedDate.getMonth(), empJoinedDate.getDate());
          const isFuture = day > today;

          if (!isBeforeJoining && !isFuture) {
            const dStr = format(day, 'yyyy-MM-dd');
            const status = recordsMap[emp.id]?.[dStr] || 'PRESENT'; // default to PRESENT
            
            if (status === 'PRESENT') present++;
            if (status === 'ABSENT') absent++;
            if (status === 'HALF_DAY') half++;
            if (status === 'OVERTIME') leave++;
          }
        });

        stats[emp.id] = { present, absent, half, leave };
      });
      setMonthlyStats(stats);

    } catch (e) {
      console.error(e);
    } finally {
      loading && setLoading(false);
    }
  };

  const markAttendance = (empId, status) => {
    setAttendanceForDate(prev => ({
      ...prev,
      [empId]: status
    }));
  };

  const handleMarkAll = (status) => {
    const newMap = {};
    employees.forEach(emp => {
      const joinedDate = emp.joining_date ? new Date(emp.joining_date) : null;
      const isBeforeJoining = joinedDate && selectedDate < new Date(joinedDate.setHours(0,0,0,0));
      if (!isBeforeJoining) {
        newMap[emp.id] = status;
      }
    });
    setAttendanceForDate(newMap);
  };

  const handleSave = async () => {
    if (selectedDate > todayEnd) return;
    setSaving(true);
    try {
      const dateString = format(selectedDate, 'yyyy-MM-dd');
      const records = Object.entries(attendanceForDate)
        .filter(([_, status]) => status) // only marked
        .map(([empId, status]) => ({
          employee_id: empId,
          status,
          overtime_hours: 0,
          notes: ''
        }));

      await api.post('/attendance/bulk', {
        date: dateString,
        records
      });

      // Refetch to update monthly stats
      fetchData();
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  const renderCalendar = () => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const weekDays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

    return (
      <div className="w-full max-w-sm">
        <div className="flex justify-between items-center mb-4">
          <div className="flex space-x-2">
            <Button variant="outline" size="icon" onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <span className="font-semibold text-lg">{format(currentMonth, 'MMMM yyyy')}</span>
        </div>

        <div 
          className="text-center text-sm mb-2 text-muted-foreground font-medium"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}
        >
          {weekDays.map(d => <div key={d}>{d}</div>)}
        </div>

        <div 
          className="gap-1"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}
        >
          {days.map(day => {
            const isSelected = isSameDay(day, selectedDate);
            const isCurrentMonth = day.getMonth() === currentMonth.getMonth();
            const isFuture = day > todayEnd;
            
            return (
              <div
                key={day.toISOString()}
                onClick={() => {
                  if (isFuture) return;
                  setSelectedDate(day);
                  if (!isCurrentMonth) setCurrentMonth(day);
                }}
                className={`
                  aspect-square flex items-center justify-center rounded-full text-sm cursor-pointer transition-colors
                  ${isSelected ? 'font-bold text-white' : ''}
                  ${isFuture ? 'cursor-not-allowed opacity-20 text-muted-foreground' : (!isSelected && isCurrentMonth ? 'hover:bg-muted' : '')}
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

                    return (
                      <div key={emp.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border last:border-0">
                        <div>
                          <p className="font-semibold text-foreground">{emp.name}</p>
                          <p className="text-xs text-muted-foreground">{emp.role || 'Employee'}</p>
                        </div>

                        {isBeforeJoining ? (
                          <div className="text-sm text-muted-foreground italic bg-slate-100 px-3 py-1 rounded-full border border-slate-200 w-fit">
                            Joined on {format(new Date(emp.joining_date), 'dd MMM yyyy')}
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
                          <td className="px-4 py-3 font-medium">{emp.name}</td>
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
