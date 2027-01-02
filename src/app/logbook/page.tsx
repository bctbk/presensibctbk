'use client'

import React, { useEffect, useState, useRef } from 'react'
import {
  FileText, ChevronLeft, RefreshCw, Camera, MapPin, X, SwitchCamera, Plus, Trash2, Send
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'

interface UserData {
  fullName: string
  position: string
}

interface BreakLocationTag {
  lat: number
  lng: number
  accuracy: number | null
  capturedAt: string
  address?: string
}

// [EDIT] Standarisasi ukuran foto VERTIKAL (9:16) & batas < 6 KB
const ATTENDANCE_PHOTO_BUCKET = 'attendance-photos'
const STANDARD_PHOTO_WIDTH = 180
const STANDARD_PHOTO_HEIGHT = 320
const STANDARD_PHOTO_QUALITY = 0.45
const MAX_PHOTO_BYTES = 6 * 1024 // Target < 6 KB (6144 byte)

export default function LogbookPage() {
  const router = useRouter()

  const [userId, setUserId] = useState<string | null>(null)
  const [userData, setUserData] = useState<UserData>({ fullName: '', position: '' })

  // Data Absensi yang sedang aktif
  const [attendanceId, setAttendanceId] = useState<number | null>(null)
  const [shiftName, setShiftName] = useState<string>('')
  const [attendanceDate, setAttendanceDate] = useState<string>('')
  const [breakStart, setBreakStart] = useState<string | null>(null)
  const [breakEnd, setBreakEnd] = useState<string | null>(null)
  const [startFotoUrl, setStartFotoUrl] = useState<string | null>(null)
  const [endFotoUrl, setEndFotoUrl] = useState<string | null>(null)

  // Data Logbook
  const [logbookId, setLogbookId] = useState<number | null>(null)
  const [tasks, setTasks] = useState<string[]>([])
  const [selectedTask, setSelectedTask] = useState('')
  const [otherTask, setOtherTask] = useState('')
  const [standardTasks, setStandardTasks] = useState<string[]>([])
  const [formData, setFormData] = useState({ description: '' })

  // State UI
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [statusLogbook, setStatusLogbook] = useState('')
  const [isUpdatingBreak, setIsUpdatingBreak] = useState(false)
  const [breakMessage, setBreakMessage] = useState('')

  // State Pop-up Foto & Marking Tag Lokasi Istirahat Siang
  const [breakModalType, setBreakModalType] = useState<'start' | 'end' | null>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const [locationTag, setLocationTag] = useState<BreakLocationTag | null>(null)
  const [isLocating, setIsLocating] = useState(false)
  const [locationError, setLocationError] = useState('')

  // State kamera perangkat
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user')
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)

  // --- Daftar Tugas Sesuai Jabatan ---
  const tugasPPNPN = [
    "Membersihkan ruangan kantor dan area kerja",
    "Pengarsipan, pemindaian, scan dokumen dan surat",
    "Membantu belanja kebutuhan kantor",
    "Input data ke aplikasi atau excel",
    "Membantu administrasi, rekapitulasi dan absensi kepegawaian",
    "Verifikasi kelengkapan dokumen",
    "Membantu penyusunan laporan",
    "Validasi surat masuk dan keluar",
    "Pelayanan konsultasi tamu dan satker",
    "Membantu kegiatan rapat dan dokumentasi",
    "Membantu pegawai dalam tugas kantor",
    "Lainnya"
  ]
  const tugasSatpam = [
    "Patroli area luar dan dalam kantor 3x",
    "Membantu membuka pintu gerbang atau menyeberangkan kendaraan pegawai dan tamu",
    "Mencatat, mengatur area parkir dan akses kendaraan masuk keluar",
    "Menyapu dan membersihkan lapangan",
    "Menghidupkan lampu tanaman, menyiram air taman, membersihkan pos jaga",
    "Mematikan lampu, AC, keran air, mesin pompa air, memeriksa seluruh ruangan dari lantai 1-3",
    "Mengibarkan dan menurunkan bendera merah putih",
    "Lainnya"
  ]
  const tugasSupir = [
    "Mencuci Mobil Kepala Kantor",
    "Mencuci Mobil Operasional Rush",
    "Mencuci Mobil Operasional Wuling",
    "Mencuci Motor Operasional",
    "Mengantar Ka.Kantor atau pegawai sesuai jadwal",
    "Memastikan kendaraan siap digunakan Accu, air wipper, tekanan angin",
    "Lainnya"
  ]
  const tugasCS = [
    "Menyapu, mengepel, membersihkan meja ruangan pagi siang sore",
    "Membersihkan halaman, memotong rumput dan merawat tanaman",
    "Membersihkan kamar mandi pagi siang sore",
    "Membantu Resepsionis dan mengarahkan tamu",
    "Lainnya"
  ]

  // --- FETCH DATA UTAMA ---
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true)
      try {
        const { data: { user }, error: userErr } = await supabase.auth.getUser()
        if (userErr || !user) throw new Error('Sesi login tidak ditemukan.')
        setUserId(user.id)

        const { data: profile } = await supabase
          .from('profiles')
          .select('full_name, position')
          .eq('id', user.id)
          .maybeSingle()

        const position = profile?.position || ''
        setUserData({ fullName: profile?.full_name || user.email!, position })

        if (position.toLowerCase().includes('satpam')) setStandardTasks(tugasSatpam)
        else if (position.toLowerCase().includes('supir')) setStandardTasks(tugasSupir)
        else if (position.toLowerCase().includes('cs')) setStandardTasks(tugasCS)
        else if (position) setStandardTasks(tugasPPNPN)
        else setStandardTasks([])

        const { data: activeSession, error: attError } = await supabase
          .from('attendances')
          .select('id, shift, attendance_date, break_start, break_end, startfoto, endfoto')
          .eq('user_id', user.id)
          .is('check_out', null)
          .order('check_in', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (attError) throw attError

        if (!activeSession) {
          setError('Anda belum melakukan Absen Masuk (atau sudah Checkout). Silakan absen masuk dulu.')
          setIsLoading(false)
          return
        }

        setAttendanceId(activeSession.id)
        setShiftName(activeSession.shift)
        setBreakStart(activeSession.break_start ?? null)
        setBreakEnd(activeSession.break_end ?? null)
        setStartFotoUrl(activeSession.startfoto ?? null)
        setEndFotoUrl(activeSession.endfoto ?? null)

        const formattedDate = new Date(activeSession.attendance_date).toLocaleDateString('id-ID', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        })
        setAttendanceDate(formattedDate)

        const { data: logbook } = await supabase
          .from('logbooks')
          .select('id, status, description')
          .eq('attendance_id', activeSession.id)
          .maybeSingle()

        if (logbook) {
          setLogbookId(logbook.id)
          setStatusLogbook(logbook.status)
          setFormData({ description: logbook.description || '' })

          const { data: existingTasks } = await supabase
            .from('tasks')
            .select('task_name')
            .eq('logbook_id', logbook.id)

          if (existingTasks) {
            setTasks(existingTasks.map(t => t.task_name))
          }
        } else {
          const now = new Date()
          const startYear = new Date(now.getFullYear(), 0, 1)
          const days = Math.floor((now.getTime() - startYear.getTime()) / 86400000)
          const weekNumber = Math.ceil((days + startYear.getDay() + 1) / 7)
          const randomVerify = ((activeSession.id + weekNumber) % 100) < 5

          const { data: newLogbook, error: insertErr } = await supabase
            .from('logbooks')
            .insert({
              user_id: user.id,
              attendance_id: activeSession.id,
              shift: activeSession.shift,
              log_date: activeSession.attendance_date,
              activity_name: randomVerify ? 'random' : 'system',
              status: 'IN_PROGRESS'
            })
            .select('id')
            .single()

          if (insertErr) throw insertErr
          setLogbookId(newLogbook.id)
          setStatusLogbook('IN_PROGRESS')
        }
      } catch (err: any) {
        console.error("Error Fetching:", err)
        setError(err.message || 'Terjadi kesalahan memuat data.')
      } finally {
        setIsLoading(false)
      }
    }

    fetchData()
  }, [])

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    }
  }, [photoPreviewUrl])

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.onloadedmetadata = null
      videoRef.current.srcObject = null
    }
    setCameraReady(false)
  }

  const startCameraStream = async (facing: 'user' | 'environment') => {
    setCameraError('')
    setCameraReady(false)
    stopCameraStream()

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError('Kamera langsung membutuhkan HTTPS atau localhost. Gunakan tombol "Ambil Selfie (File)" di bawah.')
      return
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser tidak mendukung akses kamera langsung. Gunakan tombol "Ambil Selfie (File)" di bawah.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facing === 'user' ? { ideal: 'user' } : { ideal: 'environment' },
          aspectRatio: { ideal: 9 / 16 }
        },
        audio: false
      })
      streamRef.current = stream

      const videoEl = videoRef.current
      if (videoEl) {
        videoEl.srcObject = stream
        videoEl.onloadedmetadata = async () => {
          try {
            await videoEl.play()
            setCameraReady(true)
          } catch (playErr: any) {
            if (playErr?.name !== 'AbortError') {
              setCameraError('Gagal memutar preview kamera.')
            }
          }
        }
      }
    } catch (camErr: any) {
      console.error('Camera error:', camErr)
      setCameraError(
        camErr?.name === 'NotAllowedError'
          ? 'Izin kamera diblokir. Aktifkan izin Camera di browser atau gunakan "Ambil Selfie (File)".'
          : 'Kamera perangkat tidak dapat dibuka. Coba ganti kamera atau gunakan "Ambil Selfie (File)".'
      )
    }
  }

  useEffect(() => {
    if (!breakModalType || photoPreviewUrl) return
    startCameraStream(cameraFacing)
    return () => {
      stopCameraStream()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakModalType, cameraFacing, photoPreviewUrl])

  // [EDIT] Kompresi & downscale bertahap hingga < 6 KB
  const blobToFileUnderLimit = async (
    sourceCanvas: HTMLCanvasElement,
    fileName: string,
    maxBytes = MAX_PHOTO_BYTES
  ): Promise<File | null> => {
    let workingCanvas = sourceCanvas
    let bestBlob: Blob | null = null

    for (let pass = 0; pass < 8; pass++) {
      let quality = STANDARD_PHOTO_QUALITY

      for (let i = 0; i < 8; i++) {
        const blob = await new Promise<Blob | null>((resolve) =>
          workingCanvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
        )
        if (!blob) return null
        bestBlob = blob

        if (blob.size < maxBytes) {
          return new File([blob], fileName, { type: 'image/jpeg' })
        }
        quality = Math.max(0.08, quality - 0.06)
      }

      const nextCanvas = document.createElement('canvas')
      nextCanvas.width = Math.max(90, Math.round(workingCanvas.width * 0.72))
      nextCanvas.height = Math.max(160, Math.round(workingCanvas.height * 0.72))
      const nextCtx = nextCanvas.getContext('2d')
      if (!nextCtx) break
      nextCtx.drawImage(workingCanvas, 0, 0, nextCanvas.width, nextCanvas.height)
      workingCanvas = nextCanvas
    }

    return bestBlob ? new File([bestBlob], fileName, { type: 'image/jpeg' }) : null
  }

  // [EDIT] Standarisasi ukuran VERTIKAL (180x320) + masking & watermark alamat
  const drawCoverAndMask = (
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number,
    mirror: boolean,
    type: 'start' | 'end' | null,
    loc: BreakLocationTag | null
  ): Promise<File | null> => {
    return new Promise((resolve) => {
      const canvas = canvasRef.current
      if (!canvas) return resolve(null)

      canvas.width = STANDARD_PHOTO_WIDTH
      canvas.height = STANDARD_PHOTO_HEIGHT
      const ctx = canvas.getContext('2d')
      if (!ctx) return resolve(null)

      const targetRatio = STANDARD_PHOTO_WIDTH / STANDARD_PHOTO_HEIGHT
      const srcRatio = srcWidth / srcHeight
      let drawW = srcWidth
      let drawH = srcHeight
      let offsetX = 0
      let offsetY = 0

      if (srcRatio > targetRatio) {
        drawW = srcHeight * targetRatio
        offsetX = (srcWidth - drawW) / 2
      } else {
        drawH = srcWidth / targetRatio
        offsetY = (srcHeight - drawH) / 2
      }

      ctx.save()
      if (mirror) {
        ctx.translate(STANDARD_PHOTO_WIDTH, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(source, offsetX, offsetY, drawW, drawH, 0, 0, STANDARD_PHOTO_WIDTH, STANDARD_PHOTO_HEIGHT)
      ctx.restore()

      const boxHeight = 58
      const boxY = STANDARD_PHOTO_HEIGHT - boxHeight
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)'
      ctx.fillRect(0, boxY, STANDARD_PHOTO_WIDTH, boxHeight)

      const addressText = loc
        ? [
            `${loc.lat}, ${loc.lng}`,
            loc.accuracy != null ? `±${loc.accuracy}m` : null,
            loc.address?.trim() || null
          ]
            .filter(Boolean)
            .join(' | ')
        : 'Lokasi belum tersedia'

      ctx.fillStyle = '#fbbf24'
      ctx.font = 'bold 8px sans-serif'
      ctx.fillText(
        `${type === 'start' ? 'START' : 'END'} | ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`,
        6,
        boxY + 11
      )

      ctx.fillStyle = '#f8fafc'
      ctx.font = '7px sans-serif'
      ctx.fillText(addressText.slice(0, 30), 6, boxY + 23)
      if (addressText.length > 30) {
        ctx.fillText(addressText.slice(30, 60), 6, boxY + 34)
      }
      if (addressText.length > 60) {
        ctx.fillText(addressText.slice(60, 90), 6, boxY + 45)
      }

      const fileName = `istirahat_${type ?? 'break'}_${attendanceId ?? 'sess'}_${Date.now()}.jpg`;
      blobToFileUnderLimit(canvas, fileName, MAX_PHOTO_BYTES).then(resolve)
    })
  }

  const captureFromCamera = async () => {
    const video = videoRef.current
    if (!video || !cameraReady) return

    const file = await drawCoverAndMask(
      video,
      video.videoWidth || STANDARD_PHOTO_WIDTH,
      video.videoHeight || STANDARD_PHOTO_HEIGHT,
      cameraFacing === 'user',
      breakModalType,
      locationTag
    )
    if (!file) return

    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoFile(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    stopCameraStream()
  }

  const reverseGeocodeAddress = async (lat: number, lng: number): Promise<string> => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        { headers: { Accept: 'application/json' } }
      )
      if (!res.ok) throw new Error('Geocoding gagal')
      const data = await res.json()
      return data?.display_name || `${lat}, ${lng}`
    } catch {
      return `${lat}, ${lng}`
    }
  }

  const captureLocationTag = () => {
    setLocationError('')
    if (!navigator.geolocation) {
      setLocationError('Browser tidak mendukung GPS / Geolocation.')
      return
    }

    setIsLocating(true)
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6))
        const lng = Number(pos.coords.longitude.toFixed(6))
        const accuracy = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null
        const address = await reverseGeocodeAddress(lat, lng)

        setLocationTag({
          lat,
          lng,
          accuracy,
          capturedAt: new Date().toISOString(),
          address
        })
        setIsLocating(false)
      },
      (geoErr) => {
        console.error('Geolocation error:', geoErr)
        setLocationError('Gagal mengambil tag lokasi. Pastikan izin lokasi (GPS) aktif.')
        setIsLocating(false)
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    )
  }

  const openBreakModal = (type: 'start' | 'end') => {
    if (!attendanceId || !userId) return
    if (type === 'end' && !breakStart) {
      setError('Klik "Mulai Istirahat Siang" terlebih dahulu.')
      return
    }

    setError('')
    setBreakMessage('')
    setCameraError('')
    setCameraFacing('user')
    setPhotoFile(null)
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoPreviewUrl(null)
    setLocationTag(null)
    setBreakModalType(type)
    captureLocationTag()
  }

  const closeBreakModal = () => {
    stopCameraStream()
    setBreakModalType(null)
    setPhotoFile(null)
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoPreviewUrl(null)
    setLocationError('')
    setCameraError('')
  }

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0] || null
    if (!rawFile) return
    stopCameraStream()

    const img = new Image()
    const tempUrl = URL.createObjectURL(rawFile)
    img.onload = async () => {
      const normalized = await drawCoverAndMask(
        img,
        img.naturalWidth || STANDARD_PHOTO_WIDTH,
        img.naturalHeight || STANDARD_PHOTO_HEIGHT,
        false,
        breakModalType,
        locationTag
      )
      URL.revokeObjectURL(tempUrl)
      if (!normalized) return
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
      setPhotoFile(normalized)
      setPhotoPreviewUrl(URL.createObjectURL(normalized))
    }
    img.src = tempUrl
  }

  const handleBreakAttendance = async (type: 'start' | 'end') => {
    if (!attendanceId || !userId) return
    if (type === 'end' && !breakStart) {
      setError('Klik "Mulai Istirahat Siang" terlebih dahulu.')
      return
    }
    if (!photoFile) {
      setLocationError('Ambil foto selfie istirahat siang terlebih dahulu.')
      return
    }
    if (photoFile.size >= MAX_PHOTO_BYTES) {
      setLocationError('Ukuran foto masih 6 KB atau lebih. Silakan foto ulang.')
      return
    }
    if (!locationTag) {
      setLocationError('Tag lokasi GPS belum tersedia. Klik "Refresh Tag Lokasi".')
      return
    }

    setIsUpdatingBreak(true)
    setError('')
    setBreakMessage('')

    const nowIso = new Date().toISOString()

    try {
      const filePath = `break/${userId}/${attendanceId}_${type}.jpg`

      const { error: uploadErr } = await supabase.storage
        .from(ATTENDANCE_PHOTO_BUCKET)
        .upload(filePath, photoFile, { contentType: 'image/jpeg', upsert: true })

      if (uploadErr) throw uploadErr

      const { data: publicUrlData } = supabase.storage
        .from(ATTENDANCE_PHOTO_BUCKET)
        .getPublicUrl(filePath)

      const fotoUrl = publicUrlData.publicUrl

      const payload =
        type === 'start'
          ? {
              break_start: nowIso,
              startfoto: fotoUrl
            }
          : {
              break_end: nowIso,
              endfoto: fotoUrl
            }

      const { data, error: breakErr } = await supabase
        .from('attendances')
        .update(payload)
        .eq('id', attendanceId)
        .eq('user_id', userId)
        .select('break_start, break_end, startfoto, endfoto')
        .single()

      if (breakErr) throw breakErr

      setBreakStart(data.break_start ?? null)
      setBreakEnd(data.break_end ?? null)
      setStartFotoUrl(data.startfoto ?? fotoUrl)
      if (type === 'end') setEndFotoUrl(data.endfoto ?? fotoUrl)

      setBreakMessage(
        type === 'start'
          ? `Mulai istirahat tercatat + foto (${(photoFile.size / 1024).toFixed(1)} KB) & GPS tersimpan.`
          : `Selesai istirahat tercatat + foto (${(photoFile.size / 1024).toFixed(1)} KB) & GPS tersimpan.`
      )
      closeBreakModal()
    } catch (err: any) {
      console.error('Break update error:', err)
      setLocationError(err.message || 'Gagal mengunggah foto / mencatat presensi istirahat siang.')
    } finally {
      setIsUpdatingBreak(false)
    }
  }

  const addTask = () => {
    let newTask = selectedTask
    if (selectedTask === 'Lainnya' && otherTask.trim() !== '') newTask = otherTask.trim()
    if (!newTask || tasks.includes(newTask)) return
    setTasks(prev => [...prev, newTask])
    setSelectedTask('')
    setOtherTask('')
  }

  const removeTask = (index: number) => setTasks(prev => prev.filter((_, i) => i !== index))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!logbookId || tasks.length === 0) {
      setError('Isi minimal satu tugas sebelum submit.')
      return
    }

    setIsSubmitting(true)
    setError('')

    try {
      const { error: updateErr } = await supabase
        .from('logbooks')
        .update({
          description: formData.description,
          status: 'COMPLETED'
        })
        .eq('id', logbookId)

      if (updateErr) throw updateErr

      await supabase.from('tasks').delete().eq('logbook_id', logbookId)

      const taskRows = tasks.map(t => ({ logbook_id: logbookId, task_name: t }))
      const { error: insertErr } = await supabase.from('tasks').insert(taskRows)

      if (insertErr) throw insertErr

      setStatusLogbook('COMPLETED')
      router.replace('/dashboard')
    } catch (err: any) {
      console.error('Supabase Error:', err)
      setError('Gagal menyimpan logbook.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) return (
    <div className="flex h-screen items-center justify-center bg-gray-50">
      <div className="text-center">
        <RefreshCw className="animate-spin text-blue-600 w-8 h-8 mx-auto mb-2" />
        <span className="text-gray-600 font-medium">Memuat Logbook Shift Aktif...</span>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-6 font-sans">
      <header className="flex items-center justify-between mb-6">
        <button onClick={() => router.back()} className="flex items-center text-blue-700 font-medium hover:underline">
          <ChevronLeft size={20} className="mr-1" /> Kembali
        </button>
        <h1 className="text-2xl font-bold text-gray-800 flex items-center">
          <FileText className="mr-2 text-blue-600" /> Logbook
        </h1>
      </header>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-6 text-sm font-medium">
          {error}
        </div>
      )}

      {!error && (
        <div className="bg-white p-5 rounded-xl shadow-sm border-l-4 border-blue-500 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-gray-500 font-bold uppercase tracking-wide">Logbook Untuk Sesi:</p>
            <p className="text-lg font-bold text-gray-800 mt-1">
              SHIFT {shiftName ? shiftName.toUpperCase() : '-'}
            </p>
            <p className="text-sm text-gray-600">{attendanceDate}</p>
            <p className="text-xs text-gray-500 mt-1">
              {userData.fullName} {userData.position ? `• ${userData.position}` : ''}
            </p>
            <div className={`inline-block mt-2 px-3 py-1 rounded-full text-[10px] font-bold ${statusLogbook === 'COMPLETED' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
              {statusLogbook === 'COMPLETED' ? 'STATUS: SELESAI' : 'STATUS: BELUM SELESAI'}
            </div>
          </div>

          <div className="flex flex-col gap-2 min-w-[280px]">
            <label className="text-[10px] font-bold text-gray-400 uppercase">Presensi Istirahat Siang:</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isUpdatingBreak || Boolean(breakStart)}
                onClick={() => openBreakModal('start')}
                className="flex-1 bg-amber-500 hover:bg-amber-600 disabled:bg-gray-300 text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-all active:scale-95 flex items-center justify-center gap-1.5"
              >
                <Camera size={16} />
                {breakStart ? 'Sudah Mulai Istirahat' : 'Mulai Istirahat Siang'}
              </button>
              <button
                type="button"
                disabled={isUpdatingBreak || !breakStart || Boolean(breakEnd)}
                onClick={() => openBreakModal('end')}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-all active:scale-95 flex items-center justify-center gap-1.5"
              >
                <Camera size={16} />
                {breakEnd ? 'Sudah Selesai Istirahat' : 'Selesai Istirahat Siang'}
              </button>
            </div>
            <p className="text-xs text-gray-500">
              Mulai: {breakStart ? new Date(breakStart).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'} |{' '}
              Selesai: {breakEnd ? new Date(breakEnd).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}
            </p>
            {(startFotoUrl || endFotoUrl) && (
              <div className="flex gap-3 text-xs">
                {startFotoUrl && (
                  <a href={startFotoUrl} target="_blank" rel="noopener noreferrer" className="text-amber-700 underline font-medium">
                    Lihat startfoto
                  </a>
                )}
                {endFotoUrl && (
                  <a href={endFotoUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline font-medium">
                    Lihat endfoto
                  </a>
                )}
              </div>
            )}
            {breakMessage && (
              <p className="text-xs font-semibold text-emerald-700">{breakMessage}</p>
            )}
          </div>
        </div>
      )}

      {!error && (
        <form onSubmit={handleSubmit} className="bg-white p-5 rounded-xl shadow-sm space-y-5">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Daftar Tugas</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedTask}
                onChange={(e) => setSelectedTask(e.target.value)}
                className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm"
              >
                <option value="">-- Pilih Tugas --</option>
                {standardTasks.map((task) => (
                  <option key={task} value={task}>{task}</option>
                ))}
              </select>
              {selectedTask === 'Lainnya' && (
                <input
                  type="text"
                  value={otherTask}
                  onChange={(e) => setOtherTask(e.target.value)}
                  placeholder="Tulis tugas lainnya..."
                  className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm"
                />
              )}
              <button
                type="button"
                onClick={addTask}
                className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-1"
              >
                <Plus size={16} /> Tambah
              </button>
            </div>

            {tasks.length > 0 && (
              <ul className="mt-3 space-y-2">
                {tasks.map((t, idx) => (
                  <li key={`${t}-${idx}`} className="flex items-center justify-between bg-gray-50 px-3 py-2 rounded-lg text-sm">
                    <span>{t}</span>
                    <button type="button" onClick={() => removeTask(idx)} className="text-red-600 hover:text-red-800">
                      <Trash2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Catatan / Uraian</label>
            <textarea
              rows={4}
              value={formData.description}
              onChange={(e) => setFormData({ description: e.target.value })}
              placeholder="Tuliskan ringkasan pekerjaan hari ini..."
              className="w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white px-6 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2"
          >
            <Send size={16} />
            {isSubmitting ? 'Menyimpan...' : 'Simpan Logbook'}
          </button>
        </form>
      )}

      {/* Pop-up Selfie Kamera Perangkat + Marking Tag Lokasi Saat Istirahat Siang */}
      {breakModalType && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-base font-bold text-gray-800 flex items-center gap-2">
                <Camera className="text-blue-600" size={18} />
                {breakModalType === 'start' ? 'Selfie & Lokasi Mulai Istirahat' : 'Selfie & Lokasi Selesai Istirahat'}
              </h2>
              <button type="button" onClick={closeBreakModal} className="text-gray-400 hover:text-gray-700">
                <X size={20} />
              </button>
            </div>

            <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-blue-900 flex items-center gap-1">
                  <MapPin size={14} /> Marking Tag Lokasi (GPS)
                </span>
                <button
                  type="button"
                  onClick={captureLocationTag}
                  disabled={isLocating}
                  className="text-blue-700 font-semibold underline disabled:opacity-50"
                >
                  {isLocating ? 'Mengambil...' : 'Refresh Tag Lokasi'}
                </button>
              </div>
              {locationTag ? (
                <>
                  <p className="text-blue-900 font-medium">{locationTag.address}</p>
                  <p className="text-blue-700 font-mono text-[11px]">
                    {locationTag.lat}, {locationTag.lng} {locationTag.accuracy != null ? `(±${locationTag.accuracy}m)` : ''}
                  </p>
                </>
              ) : (
                <p className="text-blue-700">Menunggu koordinat GPS...</p>
              )}
            </div>

            {cameraError && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-3 text-xs">
                {cameraError}
              </div>
            )}

            {locationError && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-xs">
                {locationError}
              </div>
            )}

            <div className="flex flex-col items-center gap-3">
              {!photoPreviewUrl ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`aspect-[9/16] w-full max-w-[230px] object-cover rounded-xl bg-black ${
                      cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  <div className="flex flex-wrap gap-2 w-full justify-center">
                    <button
                      type="button"
                      onClick={() => setCameraFacing(prev => prev === 'user' ? 'environment' : 'user')}
                      className="px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5"
                    >
                      <SwitchCamera size={15} /> Ganti Kamera
                    </button>
                    <button
                      type="button"
                      disabled={!cameraReady}
                      onClick={captureFromCamera}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Camera size={15} /> Jepret Selfie
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 w-full">
                  <img
                    src={photoPreviewUrl}
                    alt="Preview selfie vertikal"
                    className="aspect-[9/16] w-full max-w-[200px] object-contain rounded-xl border bg-slate-900"
                  />
                  {photoFile && (
                    <p className="text-xs text-gray-600">
                      Ukuran file: <strong>{(photoFile.size / 1024).toFixed(2)} KB</strong> (target &lt; 6 KB)
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoFile(null)
                      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
                      setPhotoPreviewUrl(null)
                    }}
                    className="text-xs text-blue-700 font-semibold underline"
                  >
                    Foto Ulang
                  </button>
                </div>
              )}

              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="user"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="text-xs text-gray-600 underline"
              >
                Ambil Selfie (File)
              </button>
            </div>

            <canvas ref={canvasRef} className="hidden" />

            <div className="flex gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={closeBreakModal}
                className="flex-1 py-2.5 rounded-xl border text-sm font-semibold text-gray-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isUpdatingBreak || !photoFile || !locationTag}
                onClick={() => handleBreakAttendance(breakModalType)}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-sm font-bold"
              >
                {isUpdatingBreak ? 'Mengunggah...' : 'Simpan Presensi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
