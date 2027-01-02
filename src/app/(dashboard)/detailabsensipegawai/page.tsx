'use client'

import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import XLSX from 'xlsx-js-style'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { Image as ImageIcon, Coffee } from 'lucide-react'

import {
  FileSpreadsheet,
  FileText,
  User,
  Calendar,
  Filter,
  Clock,
  Search,
  ChevronDown,
  AlertCircle,
  XCircle,
  Briefcase,
  FileText as FileIcon,
  Loader2,
  UserCheck,
  Edit,
  Trash2,
  X
} from 'lucide-react'
import { Toaster, toast } from 'react-hot-toast'
import {
  format,
  eachDayOfInterval,
  startOfMonth,
  endOfMonth,
  parseISO,
  isAfter,
  startOfDay,
  isSunday,
  isSaturday,
  isBefore,
  isSameDay
} from 'date-fns'
import { id as idLocale } from 'date-fns/locale'
import dayjs from 'dayjs'

// --- Types ---
type Profile = {
  id: string
  full_name: string
  position: string
}

type ShiftDetail = {
  id: string
  shiftName: string
  checkIn: string | null
  checkOut: string | null
  breakStart: string | null
  breakEnd: string | null
  startFoto: string | null
  endFoto: string | null
  checkInLocation: string | null
  checkOutLocation: string | null
  checkInDistanceM: string | null
  checkOutDistanceM: string | null
  checkInPhoto: string | null
  checkOutPhoto: string | null
  lateMinutes: number
  isLate: boolean
}

type DailyRecord = {
  profileId: string
  profileName: string
  profilePosition: string
  date: Date
  dateStr: string
  dayName: string
  status: string
  statusCode: 'H' | '2x' | 'T' | '2T¹' | '2T²' | 'A' | 'I' | 'C' | 'S' | '½' | '-' | 'Libur'
  shifts: ShiftDetail[]
  notes: string
  color: string
}

export default function DetailAbsensiPegawaiPage() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  // --- Filter State ---
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selectedProfileId, setSelectedProfileId] = useState<string>('')

  const [searchTerm, setSearchTerm] = useState('')
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const [filterType, setFilterType] = useState<'daily' | 'monthly' | 'custom'>('daily')

  const [selectedDate, setSelectedDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
  const [month, setMonth] = useState<number>(new Date().getMonth())
  const [year, setYear] = useState<number>(new Date().getFullYear())
  const [startDate, setStartDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))
  const [endDate, setEndDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'))

  // --- Data State ---
  const [dailyRecords, setDailyRecords] = useState<DailyRecord[]>([])
  const [stats, setStats] = useState({
    tepatWaktu: 0, telat: 0, izin: 0, cuti: 0, alpha: 0, totalLateMinutes: 0
  })

  // --- Edit Modal State ---
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [editForm, setEditForm] = useState({
    id: '',
    shiftName: '',
    checkIn: '',
    checkOut: '',
    breakStart: '',
    breakEnd: ''
  })
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null)

  // Tombol Aksi hanya aktif jika pegawai spesifik dipilih & tanggal/periode valid
  const hasValidDate =
    filterType === 'daily'
      ? Boolean(selectedDate)
      : filterType === 'monthly'
        ? Number.isFinite(month) && Number.isFinite(year)
        : Boolean(startDate && endDate)
  const canShowAction = Boolean(selectedProfileId) && hasValidDate

  // 1. Load Daftar Pegawai
  useEffect(() => {
    const fetchProfiles = async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, position')
        .neq('role', 'admin')
        .neq('is_admin', true)
        .order('full_name')

      if (data) setProfiles(data)
    }
    fetchProfiles()
  }, [])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredProfiles = profiles.filter(p =>
    p.full_name?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  // 2. Fetch Data Utama
  const fetchData = async () => {
    setLoading(true)

    try {
      let start: Date, end: Date
      if (filterType === 'daily') {
        if (!selectedDate) {
          setLoading(false)
          return
        }
        start = startOfDay(parseISO(selectedDate))
        end = startOfDay(parseISO(selectedDate))
      } else if (filterType === 'monthly') {
        const refMonth = new Date(year, month, 1)
        start = startOfMonth(refMonth)
        end = endOfMonth(refMonth)
      } else {
        if (!startDate || !endDate) {
          setLoading(false)
          return
        }
        start = startOfDay(parseISO(startDate))
        end = startOfDay(parseISO(endDate))
      }

      const startStr = format(start, 'yyyy-MM-dd')
      const endStr = format(end, 'yyyy-MM-dd')

      let targetProfiles = profiles
      if (selectedProfileId) {
        targetProfiles = profiles.filter(p => p.id === selectedProfileId)
      }

      if (targetProfiles.length === 0) {
        setLoading(false)
        return
      }

      let attQuery = supabase
        .from('attendances')
        .select(`
          id, user_id, attendance_date, shift, shift_start,
          check_in, check_out, break_start, break_end, startfoto, endfoto,
          check_in_location, check_out_location,
          check_in_distance_m, check_out_distance_m,
          check_in_photo, check_out_photo
        `)
        .gte('attendance_date', startStr)
        .lte('attendance_date', endStr)
        .order('shift', { ascending: true })

      if (selectedProfileId) attQuery = attQuery.eq('user_id', selectedProfileId)
      const { data: attData } = await attQuery

      let leaveQuery = supabase
        .from('leave_requests')
        .select('user_id, start_date, end_date, leave_type, half_day')
        .eq('status', 'Disetujui')
        .or(`start_date.lte.${endStr},end_date.gte.${startStr}`)

      if (selectedProfileId) leaveQuery = leaveQuery.eq('user_id', selectedProfileId)
      const { data: leaveData } = await leaveQuery

      let permitQuery = supabase
        .from('permission_requests')
        .select('user_id, tanggal_mulai, tanggal_selesai')
        .in('status', ['Disetujui', 'Disetujui Level 1', 'Disetujui Level 2'])
        .or(`tanggal_mulai.lte.${endStr},tanggal_selesai.gte.${startStr}`)

      if (selectedProfileId) permitQuery = permitQuery.eq('user_id', selectedProfileId)
      const { data: permitData } = await permitQuery

      const days = eachDayOfInterval({ start, end })
      const today = startOfDay(new Date())
      const newStats = { tepatWaktu: 0, telat: 0, izin: 0, cuti: 0, alpha: 0, totalLateMinutes: 0 }
      const records: DailyRecord[] = []

      for (const day of days) {
        const dateStr = format(day, 'yyyy-MM-dd')
        const isWeekend = isSunday(day) || isSaturday(day)

        for (const profile of targetProfiles) {
          const rec: DailyRecord = {
            profileId: profile.id,
            profileName: profile.full_name,
            profilePosition: profile.position,
            date: day,
            dateStr,
            dayName: format(day, 'EEEE', { locale: idLocale }),
            status: isWeekend ? 'Libur' : '-',
            statusCode: isWeekend ? 'Libur' : '-',
            shifts: [],
            notes: '',
            color: isWeekend ? 'bg-red-50/30' : 'bg-white'
          }

          const dailyAtts = attData?.filter(a => a.user_id === profile.id && a.attendance_date === dateStr) || []

          if (dailyAtts.length > 0) {
            let totalLateCount = 0

            rec.shifts = dailyAtts.map(att => {
              let lateMins = 0
              let isLate = false

              if (att.check_in) {
                const checkInTime = dayjs(att.check_in)
                const userPos = profile.position?.toUpperCase() || ''
                let lockHour = 8
                let lockMin = 0

                if ((att.shift || '').toLowerCase().includes('pagi')) {
                  if (userPos.includes('SATPAM')) {
                    [lockHour, lockMin] = [7, 5]
                  } else if (userPos.includes('CS')) {
                    [lockHour, lockMin] = [7, 30]
                  } else {
                    [lockHour, lockMin] = [8, 0]
                  }
                } else {
                  if (userPos.includes('SATPAM')) {
                    [lockHour, lockMin] = [18, 5]
                  } else {
                    [lockHour, lockMin] = [19, 0]
                  }
                }

                const shiftLimit = checkInTime.hour(lockHour).minute(lockMin).second(0)

                if (checkInTime.isAfter(shiftLimit)) {
                  lateMins = checkInTime.diff(shiftLimit, 'minute')
                  isLate = true
                  totalLateCount++
                  newStats.totalLateMinutes += lateMins
                }
              }

              return {
                id: att.id,
                shiftName: att.shift || '-',
                checkIn: att.check_in,
                checkOut: att.check_out,
                breakStart: att.break_start ?? null,
                breakEnd: att.break_end ?? null,
                startFoto: att.startfoto ?? null,
                endFoto: att.endfoto ?? null,
                checkInLocation: att.check_in_location,
                checkOutLocation: att.check_out_location,
                checkInDistanceM: att.check_in_distance_m,
                checkOutDistanceM: att.check_out_distance_m,
                checkInPhoto: att.check_in_photo,
                checkOutPhoto: att.check_out_photo,
                lateMinutes: lateMins,
                isLate
              }
            })

            if (dailyAtts.length > 1) {
              if (totalLateCount === 0) {
                rec.status = 'Hadir (2x)'; rec.statusCode = '2x'; rec.color = 'bg-green-50/60 border-l-4 border-green-500'; newStats.tepatWaktu++
              } else if (totalLateCount === 1) {
                rec.status = '2 Shift (1 Telat)'; rec.statusCode = '2T¹'; rec.color = 'bg-yellow-50/60 border-l-4 border-yellow-500'; newStats.telat++
              } else {
                rec.status = '2 Shift (2 Telat)'; rec.statusCode = '2T²'; rec.color = 'bg-yellow-100/60 border-l-4 border-yellow-600'; newStats.telat++
              }
            } else {
              if (totalLateCount > 0) {
                rec.status = 'Terlambat (T)'; rec.statusCode = 'T'; rec.color = 'bg-yellow-50/60 border-l-4 border-yellow-400'; newStats.telat++
              } else {
                rec.status = 'Hadir (H)'; rec.statusCode = 'H'; rec.color = 'bg-green-50/60 border-l-4 border-green-400'; newStats.tepatWaktu++
              }
            }
          } else if (leaveData?.some(l => {
            const s = startOfDay(parseISO(l.start_date)); const e = startOfDay(parseISO(l.end_date))
            return l.user_id === profile.id && (isAfter(day, s) || isSameDay(day, s)) && (isBefore(day, e) || isSameDay(day, e))
          })) {
            const l = leaveData.find(l => {
              const s = startOfDay(parseISO(l.start_date)); const e = startOfDay(parseISO(l.end_date))
              return l.user_id === profile.id && (isAfter(day, s) || isSameDay(day, s)) && (isBefore(day, e) || isSameDay(day, e))
            })

            if (l?.half_day) {
              rec.status = 'Setengah Hari'; rec.statusCode = '½'; rec.color = 'bg-purple-50 border-l-4 border-purple-400'
            } else if (l?.leave_type.toLowerCase().includes('sakit')) {
              rec.status = 'Sakit'; rec.statusCode = 'S'; rec.color = 'bg-orange-50 border-l-4 border-orange-400'; newStats.cuti++
            } else {
              rec.status = 'Cuti'; rec.statusCode = 'C'; rec.color = 'bg-blue-50 border-l-4 border-blue-400'; newStats.cuti++
            }
            rec.notes = l?.leave_type || ''
          } else if (permitData?.some(p => {
            const s = startOfDay(parseISO(p.tanggal_mulai)); const e = startOfDay(parseISO(p.tanggal_selesai))
            return p.user_id === profile.id && (isAfter(day, s) || isSameDay(day, s)) && (isBefore(day, e) || isSameDay(day, e))
          })) {
            rec.status = 'Izin'; rec.statusCode = 'I'; rec.color = 'bg-orange-50 border-l-4 border-orange-400'; newStats.izin++
          } else if (!isWeekend && isAfter(today, day)) {
            rec.status = 'Alpha'; rec.statusCode = 'A'; rec.color = 'bg-red-50 border-l-4 border-red-500'; newStats.alpha++
          }

          records.push(rec)
        }
      }

      setDailyRecords(records)
      setStats(newStats)
    } catch (err) {
      console.error(err)
      toast.error('Gagal memuat data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (profiles.length > 0) fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles, selectedProfileId, month, year, startDate, endDate, filterType, selectedDate])

  // --- Fungsi Edit / Hapus ---
  const formatForInput = (isoString: string | null) => {
    if (!isoString) return ''
    return dayjs(isoString).format('YYYY-MM-DDTHH:mm')
  }

  const openEditModal = (shift: ShiftDetail) => {
    if (!canShowAction) return
    setEditForm({
      id: shift.id,
      shiftName: shift.shiftName,
      checkIn: formatForInput(shift.checkIn),
      checkOut: formatForInput(shift.checkOut),
      breakStart: formatForInput(shift.breakStart),
      breakEnd: formatForInput(shift.breakEnd)
    })
    setIsEditModalOpen(true)
  }

  const handleUpdateShift = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('attendances')
        .update({
          shift: editForm.shiftName,
          check_in: editForm.checkIn ? new Date(editForm.checkIn).toISOString() : null,
          check_out: editForm.checkOut ? new Date(editForm.checkOut).toISOString() : null,
          break_start: editForm.breakStart ? new Date(editForm.breakStart).toISOString() : null,
          break_end: editForm.breakEnd ? new Date(editForm.breakEnd).toISOString() : null
        })
        .eq('id', editForm.id)
        .select()

      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error('Akses ditolak oleh database (RLS) atau data tidak ditemukan.')
      }

      toast.success('Absensi berhasil diperbarui')
      setIsEditModalOpen(false)
      await fetchData()
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Gagal memperbarui absensi')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteShift = async () => {
    if (!confirm('Apakah Anda yakin ingin MENGHAPUS data absensi ini?')) return
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('attendances')
        .delete()
        .eq('id', editForm.id)
        .select()

      if (error) throw error
      if (!data || data.length === 0) {
        throw new Error('Akses ditolak oleh database (RLS) atau data tidak ditemukan.')
      }

      toast.success('Absensi berhasil dihapus')
      setIsEditModalOpen(false)
      await fetchData()
    } catch (err: any) {
      console.error(err)
      toast.error(err.message || 'Gagal menghapus absensi')
    } finally {
      setLoading(false)
    }
  }

  const formatDistance = (dist: string | number | null) => {
    if (dist === null || dist === '') return '-'
    const parsed = Number(dist)
    return !isNaN(parsed) ? `${parsed.toFixed(1)} m` : '-'
  }

  const formatTime = (iso: string | null) => (iso ? dayjs(iso).format('HH:mm') : '-')

  // --- EXCEL & PDF ---
  const buildExportRows = () => {
    const rows: string[][] = []
    for (const rec of dailyRecords) {
      if (rec.shifts.length === 0) {
        rows.push([
          format(rec.date, 'dd/MM/yyyy'),
          rec.profileName,
          rec.profilePosition || '-',
          rec.statusCode,
          '-',
          '-',
          '-',
          '-',
          '-',
          rec.notes || rec.status
        ])
      } else {
        for (const s of rec.shifts) {
          rows.push([
            format(rec.date, 'dd/MM/yyyy'),
            rec.profileName,
            rec.profilePosition || '-',
            rec.statusCode,
            s.shiftName,
            formatTime(s.checkIn),
            formatTime(s.checkOut),
            formatTime(s.breakStart),
            formatTime(s.breakEnd),
            s.isLate ? `Telat ${s.lateMinutes} mnt` : 'Tepat Waktu'
          ])
        }
      }
    }
    return rows
  }

  const exportExcel = () => {
    const headers = [
      'Tanggal', 'Nama Pegawai', 'Jabatan', 'Status', 'Shift',
      'Masuk', 'Pulang', 'Istirahat Mulai', 'Istirahat Selesai', 'Keterangan'
    ]
    const ws = XLSX.utils.aoa_to_sheet([headers, ...buildExportRows()])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Detail Absensi')
    XLSX.writeFile(wb, `detail-absensi-${format(new Date(), 'yyyy-MM-dd')}.xlsx`)
  }

  const exportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' })
    doc.setFontSize(13)
    doc.text('Detail Absensi PPNPN & CS', 14, 15)
    autoTable(doc, {
      startY: 22,
      head: [[
        'Tanggal', 'Nama Pegawai', 'Jabatan', 'Status', 'Shift',
        'Masuk', 'Pulang', 'Istirahat Mulai', 'Istirahat Selesai', 'Keterangan'
      ]],
      body: buildExportRows(),
      styles: { fontSize: 8 }
    })
    doc.save(`detail-absensi-${format(new Date(), 'yyyy-MM-dd')}.pdf`)
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 font-sans text-xs sm:text-sm relative">
      <Toaster position="top-center" />

      {/* HEADER */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-200 mb-6 flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="w-full">
          <h1 className="text-xl font-bold text-gray-800">Detail Absensi PPNPN DAN CS</h1>
          <p className="text-gray-500 text-xs">Monitoring Individu, Shift & Presensi Istirahat Siang</p>
        </div>
        <div className="flex gap-2 w-full md:w-auto">
          <button
            onClick={exportPDF}
            className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg font-medium shadow-sm transition flex-1 md:flex-none justify-center"
          >
            <FileIcon className="w-4 h-4" /> Export PDF
          </button>
          <button
            onClick={exportExcel}
            className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium shadow-sm transition flex-1 md:flex-none justify-center"
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
        </div>
      </div>

      {/* FILTER CONTROL */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white p-4 rounded-xl shadow-sm border border-blue-100" ref={dropdownRef}>
          <label className="text-xs font-bold text-blue-800 flex items-center gap-2 mb-2">
            <User className="w-4 h-4" /> PEGAWAI (Opsional)
          </label>
          <div className="relative">
            <div
              className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-medium flex items-center justify-between cursor-pointer focus-within:ring-2 focus-within:ring-blue-500"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            >
              <input
                type="text"
                placeholder="Semua Pegawai"
                className="bg-transparent outline-none w-full cursor-pointer placeholder:text-gray-500 font-semibold"
                value={isDropdownOpen ? searchTerm : (selectedProfileId ? searchTerm : 'Semua Pegawai')}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  if (selectedProfileId) setSelectedProfileId('')
                  setIsDropdownOpen(true)
                }}
                onFocus={() => {
                  if (!selectedProfileId) setSearchTerm('')
                  setIsDropdownOpen(true)
                }}
              />
              <ChevronDown className="w-4 h-4 text-gray-400" />
            </div>

            {isDropdownOpen && (
              <div className="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-auto">
                <div
                  className="p-2.5 text-xs hover:bg-blue-50 cursor-pointer font-bold text-blue-700"
                  onClick={() => {
                    setSelectedProfileId('')
                    setSearchTerm('')
                    setIsDropdownOpen(false)
                  }}
                >
                  Semua Pegawai
                </div>
                {filteredProfiles.map(p => (
                  <div
                    key={p.id}
                    className={`p-2.5 text-xs hover:bg-blue-50 cursor-pointer ${p.id === selectedProfileId ? 'bg-blue-50 text-blue-700 font-bold' : 'text-gray-700'}`}
                    onClick={() => {
                      setSelectedProfileId(p.id)
                      setSearchTerm(p.full_name)
                      setIsDropdownOpen(false)
                    }}
                  >
                    {p.full_name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-sm border border-blue-100">
          <label className="text-xs font-bold text-blue-800 flex items-center gap-2 mb-3">
            <Filter className="w-4 h-4" /> TIPE PERIODE
          </label>
          <div className="flex bg-gray-100 p-1 rounded-lg gap-1">
            {(['daily', 'monthly', 'custom'] as const).map(type => (
              <button
                key={type}
                onClick={() => setFilterType(type)}
                className={`flex-1 py-1.5 text-[10px] sm:text-xs font-bold rounded-md transition ${filterType === type ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {type === 'daily' ? 'Harian' : type === 'monthly' ? 'Bulanan' : 'Custom'}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-sm border border-blue-100">
          <label className="text-xs font-bold text-blue-800 flex items-center gap-2 mb-2">
            <Calendar className="w-4 h-4" /> ATUR TANGGAL
          </label>
          {filterType === 'daily' ? (
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="w-full p-2.5 bg-gray-50 border rounded-lg text-xs" />
          ) : filterType === 'monthly' ? (
            <div className="flex gap-2">
              <div className="relative w-full">
                <select value={month} onChange={(e) => setMonth(parseInt(e.target.value))} className="w-full p-2.5 bg-gray-50 border rounded-lg appearance-none cursor-pointer">
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i}>{format(new Date(2023, i), 'MMMM', { locale: idLocale })}</option>
                  ))}
                </select>
                <div className="absolute right-3 top-3 pointer-events-none text-gray-400 text-xs">▼</div>
              </div>
              <div className="relative w-24">
                <select value={year} onChange={(e) => setYear(parseInt(e.target.value))} className="w-full p-2.5 bg-gray-50 border rounded-lg appearance-none cursor-pointer">
                  {[2023, 2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
                </select>
                <div className="absolute right-2 top-3 pointer-events-none text-gray-400 text-xs">▼</div>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 items-center">
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg text-xs" />
              <span className="text-gray-400 font-bold">-</span>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full p-2 bg-gray-50 border rounded-lg text-xs" />
            </div>
          )}
        </div>
      </div>

      {/* STATS SUMMARY */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-blue-700 p-4 rounded-xl border border-blue-800 text-white shadow-md relative overflow-hidden">
          <div className="absolute right-[-10px] top-[-10px] opacity-10"><Briefcase className="w-16 h-16" /></div>
          <p className="text-[10px] font-bold opacity-80 mb-1 tracking-wider uppercase">Total Kehadiran</p>
          <span className="text-3xl font-extrabold">{stats.tepatWaktu + stats.telat}</span>
          <span className="text-[10px] block opacity-80 mt-1">Hari Masuk Kerja</span>
        </div>
        <div className="bg-green-100 p-4 rounded-xl border border-green-300 text-green-800 relative overflow-hidden">
          <div className="absolute right-2 top-2 opacity-20"><UserCheck className="w-8 h-8" /></div>
          <p className="text-[10px] font-bold opacity-70 mb-1 tracking-wider uppercase">Tepat Waktu</p>
          <span className="text-2xl font-bold">{stats.tepatWaktu}</span>
        </div>
        <div className="bg-yellow-100 p-4 rounded-xl border border-yellow-300 text-yellow-800 relative overflow-hidden">
          <div className="absolute right-2 top-2 opacity-20"><Clock className="w-8 h-8" /></div>
          <p className="text-[10px] font-bold opacity-70 mb-1 tracking-wider uppercase">Terlambat</p>
          <span className="text-2xl font-bold">{stats.telat}</span>
        </div>
        <div className="bg-red-100 p-4 rounded-xl border border-red-200 text-red-800 relative overflow-hidden">
          <div className="absolute right-2 top-2 opacity-20"><XCircle className="w-8 h-8" /></div>
          <p className="text-[10px] font-bold opacity-70 mb-1 tracking-wider uppercase">Alpha</p>
          <span className="text-2xl font-bold">{stats.alpha}</span>
        </div>
        <div className="bg-blue-50 p-4 rounded-xl border border-blue-200 text-blue-800 relative overflow-hidden">
          <div className="absolute right-2 top-2 opacity-20"><FileText className="w-8 h-8" /></div>
          <p className="text-[10px] font-bold opacity-70 mb-1 tracking-wider uppercase">Cuti / Sakit</p>
          <span className="text-2xl font-bold">{stats.cuti}</span>
        </div>
        <div className="bg-orange-100 p-4 rounded-xl border border-orange-200 text-orange-800 relative overflow-hidden">
          <div className="absolute right-2 top-2 opacity-20"><AlertCircle className="w-8 h-8" /></div>
          <p className="text-[10px] font-bold opacity-70 mb-1 tracking-wider uppercase">Izin</p>
          <span className="text-2xl font-bold">{stats.izin}</span>
        </div>
      </div>

      {/* TABLE DETAIL */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center bg-white rounded-xl shadow-sm">
          <Loader2 className="animate-spin w-10 h-10 text-blue-600 mb-2" />
          <p className="text-gray-500">Memuat data absensi...</p>
        </div>
      ) : dailyRecords.length === 0 ? (
        <div className="py-20 text-center text-gray-500 border rounded-xl bg-white shadow-sm">
          <Search className="w-10 h-10 mx-auto text-gray-300 mb-2" />
          <p>Tidak ada data untuk ditampilkan pada periode ini.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs md:text-sm border-collapse">
              <thead className="bg-slate-800 text-white">
                <tr>
                  <th className="p-3.5 font-semibold w-32">Tanggal</th>
                  <th className="p-3.5 font-semibold min-w-[180px]">Nama Pegawai</th>
                  <th className="p-3.5 font-semibold w-28">Status</th>
                  <th className="p-3.5 font-semibold w-28 border-l border-slate-700">Shift</th>
                  <th className="p-3.5 font-semibold border-l border-slate-700 text-center min-w-[170px]">Masuk</th>
                  <th className="p-3.5 font-semibold border-l border-slate-700 text-center min-w-[170px]">Pulang</th>
                  {canShowAction && (
                    <th className="p-3.5 font-semibold border-l border-slate-700 text-center w-24">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {dailyRecords.map((rec, idx) => (
                  <tr key={`${rec.profileId}-${rec.dateStr}-${idx}`} className={`hover:bg-gray-50/90 transition-colors ${rec.color}`}>
                    <td className="p-3.5 whitespace-nowrap align-top">
                      <div className="font-bold text-gray-800">{format(rec.date, 'dd MMM yyyy', { locale: idLocale })}</div>
                      <div className="text-[10px] text-gray-500 uppercase font-semibold tracking-wide">{rec.dayName}</div>
                    </td>
                    <td className="p-3.5 align-top">
                      <div className="font-semibold text-gray-900">{rec.profileName}</div>
                      <div className="text-[10px] text-gray-500 uppercase font-semibold tracking-wide mt-0.5">
                        {rec.profilePosition || '-'}
                      </div>
                    </td>
                    <td className="p-3.5 align-top">
                      <span
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border shadow-sm block w-fit
                          ${rec.statusCode.includes('H') || rec.statusCode === '2x' ? 'bg-green-100 text-green-700 border-green-200' :
                            rec.statusCode.includes('T') ? 'bg-yellow-100 text-yellow-700 border-yellow-200' :
                            rec.statusCode === 'A' ? 'bg-red-100 text-red-700 border-red-200' :
                            rec.statusCode === 'C' || rec.statusCode === 'S' ? 'bg-blue-100 text-blue-700 border-blue-200' :
                            rec.statusCode === 'I' ? 'bg-orange-100 text-orange-700 border-orange-200' :
                            'bg-white text-gray-500 border-gray-200'}`}
                      >
                        {rec.statusCode}
                      </span>
                      <span className="text-[10px] text-gray-500 mt-1 block">{rec.status}</span>
                    </td>

                    <td colSpan={canShowAction ? 4 : 3} className="p-0 align-top">
                      {rec.shifts.length > 0 ? (
                        <div className="divide-y divide-gray-200">
                          {rec.shifts.map((s) => (
                            <div key={s.id} className="bg-white/70">
                              <div className={`grid ${canShowAction ? 'grid-cols-[7rem_1fr_1fr_6rem]' : 'grid-cols-[7rem_1fr_1fr]'} items-start`}>
                                <div className="p-3 border-l border-gray-100 font-semibold text-slate-700 text-xs">
                                  {s.shiftName}
                                </div>

                                <div className="p-3 border-l border-gray-100 text-center space-y-1">
                                  <div className="font-mono font-bold text-gray-900">{formatTime(s.checkIn)}</div>
                                  {s.isLate && (
                                    <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-yellow-100 text-yellow-800 rounded">
                                      +{s.lateMinutes} mnt
                                    </span>
                                  )}
                                  <div className="text-[10px] text-gray-500 truncate" title={s.checkInLocation || ''}>
                                    {s.checkInLocation || '-'} ({formatDistance(s.checkInDistanceM)})
                                  </div>
                                  {s.checkInPhoto && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImage({ url: s.checkInPhoto!, title: `Foto Masuk - ${rec.profileName}` })}
                                      className="inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline font-medium"
                                    >
                                      <ImageIcon className="w-3 h-3" /> Foto Masuk
                                    </button>
                                  )}
                                </div>

                                <div className="p-3 border-l border-gray-100 text-center space-y-1">
                                  <div className="font-mono font-bold text-gray-900">{formatTime(s.checkOut)}</div>
                                  <div className="text-[10px] text-gray-500 truncate" title={s.checkOutLocation || ''}>
                                    {s.checkOutLocation || '-'} ({formatDistance(s.checkOutDistanceM)})
                                  </div>
                                  {s.checkOutPhoto && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImage({ url: s.checkOutPhoto!, title: `Foto Pulang - ${rec.profileName}` })}
                                      className="inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline font-medium"
                                    >
                                      <ImageIcon className="w-3 h-3" /> Foto Pulang
                                    </button>
                                  )}
                                </div>

                                {canShowAction && (
                                  <div className="p-3 border-l border-gray-100 flex items-center justify-center">
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(s)}
                                      className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition"
                                      title="Edit / Hapus Absensi"
                                    >
                                      <Edit className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div className="border-t border-dashed border-amber-200 bg-amber-50/60 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                                  <Coffee className="w-3.5 h-3.5 text-amber-700" />
                                  <span>Istirahat Siang</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-slate-700">
                                  <span>Mulai: <strong className="font-mono">{formatTime(s.breakStart)}</strong></span>
                                  <span>Selesai: <strong className="font-mono">{formatTime(s.breakEnd)}</strong></span>
                                  {s.startFoto && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImage({ url: s.startFoto!, title: `Foto Mulai Istirahat - ${rec.profileName}` })}
                                      className="inline-flex items-center gap-1 text-amber-800 hover:underline font-semibold"
                                    >
                                      <ImageIcon className="w-3 h-3" /> startfoto
                                    </button>
                                  )}
                                  {s.endFoto && (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImage({ url: s.endFoto!, title: `Foto Selesai Istirahat - ${rec.profileName}` })}
                                      className="inline-flex items-center gap-1 text-emerald-800 hover:underline font-semibold"
                                    >
                                      <ImageIcon className="w-3 h-3" /> endfoto
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-4 border-l border-gray-100 text-xs text-gray-500 italic">
                          {rec.notes ? `${rec.status} — ${rec.notes}` : rec.status}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL EDIT / HAPUS */}
      {isEditModalOpen && canShowAction && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleUpdateShift} className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-gray-800">Edit Absensi & Istirahat Siang</h3>
              <button type="button" onClick={() => setIsEditModalOpen(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Shift</label>
              <input
                type="text"
                value={editForm.shiftName}
                onChange={(e) => setEditForm(prev => ({ ...prev, shiftName: e.target.value }))}
                className="w-full border rounded-lg p-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Jam Masuk</label>
                <input
                  type="datetime-local"
                  value={editForm.checkIn}
                  onChange={(e) => setEditForm(prev => ({ ...prev, checkIn: e.target.value }))}
                  className="w-full border rounded-lg p-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Jam Pulang</label>
                <input
                  type="datetime-local"
                  value={editForm.checkOut}
                  onChange={(e) => setEditForm(prev => ({ ...prev, checkOut: e.target.value }))}
                  className="w-full border rounded-lg p-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-amber-800 mb-1">Istirahat Mulai</label>
                <input
                  type="datetime-local"
                  value={editForm.breakStart}
                  onChange={(e) => setEditForm(prev => ({ ...prev, breakStart: e.target.value }))}
                  className="w-full border rounded-lg p-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-emerald-800 mb-1">Istirahat Selesai</label>
                <input
                  type="datetime-local"
                  value={editForm.breakEnd}
                  onChange={(e) => setEditForm(prev => ({ ...prev, breakEnd: e.target.value }))}
                  className="w-full border rounded-lg p-2 text-xs"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t">
              <button
                type="button"
                onClick={handleDeleteShift}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-xs font-bold"
              >
                <Trash2 className="w-4 h-4" /> Hapus
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setIsEditModalOpen(false)} className="px-4 py-2 rounded-lg border text-xs font-semibold">
                  Batal
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold">
                  Simpan
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL PREVIEW FOTO */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div className="bg-white rounded-xl p-3 max-w-sm w-full space-y-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold text-gray-700">{previewImage.title}</span>
              <button type="button" onClick={() => setPreviewImage(null)} className="text-gray-500 hover:text-gray-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={previewImage.url} alt={previewImage.title} className="w-full rounded-lg object-contain max-h-[70vh] bg-slate-900" />
          </div>
        </div>
      )}
    </div>
  )
}
