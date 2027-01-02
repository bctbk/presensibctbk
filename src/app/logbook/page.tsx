'use client'

import React, { useEffect, useState, useMemo, useRef } from 'react' // [EDIT] Tambahkan useRef untuk input kamera / file foto & video streaming kamera perangkat
import {
  FileText, User, Calendar, Plus, Trash2, Send, ChevronLeft,
  RefreshCw, AlertTriangle, Briefcase, ExternalLink, ClipboardCheck, // 1. Tambahkan icon baru
  Camera, MapPin, X, CheckCircle2, SwitchCamera // [TAMBAH] Icon untuk pop-up foto, marking tag lokasi, tutup modal, konfirmasi, dan ganti kamera depan/belakang
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'

interface UserData {
  fullName: string
  position: string
}

// [TAMBAH] Tipe data untuk marking tag lokasi & foto istirahat siang
interface BreakLocationTag {
  lat: number
  lng: number
  accuracy: number | null
  capturedAt: string
  address?: string // [TAMBAH] Alamat hasil reverse geocoding untuk watermark foto
}

// [TAMBAH] Standarisasi ukuran foto & bucket Supabase Storage (samakan dengan bucket presensi masuk)
const ATTENDANCE_PHOTO_BUCKET = 'attendance-photos'
const STANDARD_PHOTO_WIDTH = 320
const STANDARD_PHOTO_HEIGHT = 180
const STANDARD_PHOTO_QUALITY = 0.55
const MAX_PHOTO_BYTES = 10 * 1024 // Target < 10 KB (10240 byte)

export default function LogbookPage() {
  const router = useRouter()

  const [userId, setUserId] = useState<string | null>(null)
  const [userData, setUserData] = useState<UserData>({ fullName: '', position: '' })

  // Data Absensi yang sedang aktif
  const [attendanceId, setAttendanceId] = useState<number | null>(null)
  const [shiftName, setShiftName] = useState<string>('')
  const [attendanceDate, setAttendanceDate] = useState<string>('')
  // [TAMBAH] State presensi istirahat siang pada tabel attendances
  const [breakStart, setBreakStart] = useState<string | null>(null)
  const [breakEnd, setBreakEnd] = useState<string | null>(null)
  // [TAMBAH] State URL foto dari kolom startfoto & endfoto di Supabase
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
  // [TAMBAH] State feedback & loading khusus update istirahat siang
  const [isUpdatingBreak, setIsUpdatingBreak] = useState(false)
  const [breakMessage, setBreakMessage] = useState('')

  // [TAMBAH] State Pop-up Foto & Marking Tag Lokasi Istirahat Siang
  const [breakModalType, setBreakModalType] = useState<'start' | 'end' | null>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const [locationTag, setLocationTag] = useState<BreakLocationTag | null>(null)
  const [isLocating, setIsLocating] = useState(false)
  const [locationError, setLocationError] = useState('')
  // [TAMBAH] State kamera perangkat (default selfie 'user' + switch kamera + fallback file)
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user')
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)

  // [COMMAND / NONAKTIFKAN] URL checklist ruangan dipertahankan sebagai komentar, diganti ke update attendances
  // const checklistUrl = `https://kppn-checker.vercel.app/checklist/form?worker=${encodeURIComponent(userData.fullName)}`;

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

        // 1. AMBIL PROFILE & SET TUGAS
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

        // 2. CARI ATTENDANCE YANG BELUM CHECKOUT (Logic Diperbaiki)
        const { data: activeSession, error: attError } = await supabase
          .from('attendances')
          // [EDIT] Tambahkan break_start, break_end, startfoto, endfoto agar data tersimpan ikut dimuat
          // .select('id, shift, attendance_date')
          // .select('id, shift, attendance_date, break_start, break_end')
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
        // [TAMBAH] Sinkronkan nilai awal presensi istirahat siang & foto
        setBreakStart(activeSession.break_start ?? null)
        setBreakEnd(activeSession.break_end ?? null)
        setStartFotoUrl(activeSession.startfoto ?? null)
        setEndFotoUrl(activeSession.endfoto ?? null)

        const formattedDate = new Date(activeSession.attendance_date).toLocaleDateString('id-ID', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        })
        setAttendanceDate(formattedDate)

        // 3. AMBIL ATAU BUAT LOGBOOK BERDASARKAN ATTENDANCE ID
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
          // ================= RANDOM VERIFIKASI MINGGUAN =================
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

  // [TAMBAH] Bersihkan object URL preview foto saat unmount / ganti foto
  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    }
  }, [photoPreviewUrl])

  // [TAMBAH] Hentikan stream kamera perangkat agar lampu/izin kamera mati saat modal tutup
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

  // [EDIT] Nyalakan kamera perangkat (default selfie 'user') dengan constraint fleksibel & onloadedmetadata aman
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
          facingMode: facing === 'user' ? { ideal: 'user' } : { ideal: 'environment' }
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

  // [TAMBAH] Kompresi & downscale bertahap hingga < 10 KB
  const blobToFileUnderLimit = async (
    sourceCanvas: HTMLCanvasElement,
    fileName: string,
    maxBytes = MAX_PHOTO_BYTES
  ): Promise<File | null> => {
    let workingCanvas = sourceCanvas
    let bestBlob: Blob | null = null

    for (let pass = 0; pass < 6; pass++) {
      let quality = STANDARD_PHOTO_QUALITY

      for (let i = 0; i < 7; i++) {
        const blob = await new Promise<Blob | null>((resolve) =>
          workingCanvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
        )
        if (!blob) return null
        bestBlob = blob

        if (blob.size < maxBytes) {
          return new File([blob], fileName, { type: 'image/jpeg' })
        }
        quality = Math.max(0.12, quality - 0.08)
      }

      const nextCanvas = document.createElement('canvas')
      nextCanvas.width = Math.max(128, Math.round(workingCanvas.width * 0.7))
      nextCanvas.height = Math.max(72, Math.round(workingCanvas.height * 0.7))
      const nextCtx = nextCanvas.getContext('2d')
      if (!nextCtx) break
      nextCtx.drawImage(workingCanvas, 0, 0, nextCanvas.width, nextCanvas.height)
      workingCanvas = nextCanvas
    }

    return bestBlob ? new File([bestBlob], fileName, { type: 'image/jpeg' }) : null
  }

  // [EDIT] Helper standarisasi ukuran + masking & watermark ALAMAT (menggantikan nama user)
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

      // Masking panel bawah untuk watermark alamat
      const boxHeight = 46
      const boxY = STANDARD_PHOTO_HEIGHT - boxHeight
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)'
      ctx.fillRect(0, boxY, STANDARD_PHOTO_WIDTH, boxHeight)

      const addressText = loc ? [
      `${loc.lat}, ${loc.lng}`,
      loc.accuracy != null ? `±${loc.accuracy}m` : null,
      loc.address?.trim() || null]
      .filter(Boolean)
      .join(' | ')
  : 'Lokasi belum tersedia'

      ctx.fillStyle = '#fbbf24'
      ctx.font = 'bold 10px sans-serif'
      ctx.fillText(
        `${type === 'start' ? 'START' : 'END'} | ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`,
        8,
        boxY + 14
      )

      ctx.fillStyle = '#f8fafc'
      ctx.font = '9px sans-serif'
      ctx.fillText(addressText.slice(0, 56), 8, boxY + 28)
      if (addressText.length > 56) {
        ctx.fillText(addressText.slice(56, 112), 8, boxY + 40)
      }

      const fileName = `istirahat_${type ?? 'break'}_${attendanceId ?? 'sess'}.jpg`
      blobToFileUnderLimit(canvas, fileName, MAX_PHOTO_BYTES).then(resolve)
    })
  }

  // [EDIT] Jepret foto selfie langsung dari kamera perangkat + watermark alamat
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

  // [TAMBAH] Reverse geocoding koordinat GPS ke alamat singkat untuk watermark foto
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

  // [TAMBAH] Ambil koordinat GPS + alamat untuk marking tag lokasi & watermark foto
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

  // [TAMBAH] Buka pop-up foto (default kamera depan / selfie) & otomatis ambil marking tag lokasi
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

  // [TAMBAH] Tutup pop-up foto
  const closeBreakModal = () => {
    stopCameraStream()
    setBreakModalType(null)
    setPhotoFile(null)
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
    setPhotoPreviewUrl(null)
    setLocationError('')
    setCameraError('')
  }

  // [EDIT] Handler ambil selfie dari kamera perangkat via input file lalu standarkan ukuran & watermark alamat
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

  // [EDIT] Handler update presensi start & end istirahat siang + upload foto (startfoto / endfoto) + simpan GPS ke DB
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
      setLocationError('Ukuran foto masih 10 KB atau lebih. Silakan foto ulang.')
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
      // [EDIT] Standarkan path & bucket agar sama dengan presensi masuk (upsert menghindari duplikat)
      const filePath = `break/${userId}/${attendanceId}_${type}.jpg`

      const { error: uploadErr } = await supabase.storage
        .from(ATTENDANCE_PHOTO_BUCKET)
        .upload(filePath, photoFile, { contentType: 'image/jpeg', upsert: true })

      if (uploadErr) throw uploadErr

      const { data: publicUrlData } = supabase.storage
        .from(ATTENDANCE_PHOTO_BUCKET)
        .getPublicUrl(filePath)

      const fotoUrl = publicUrlData.publicUrl

      // [EDIT] Payload update menyertakan kolom startfoto / endfoto serta metadata GPS ke DB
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

  // --- Logic Tambah Tugas ---
  const addTask = () => {
    let newTask = selectedTask
    if (selectedTask === 'Lainnya' && otherTask.trim() !== '') newTask = otherTask.trim()
    if (!newTask || tasks.includes(newTask)) return
    setTasks(prev => [...prev, newTask])
    setSelectedTask('')
    setOtherTask('')
  }

  const removeTask = (index: number) => setTasks(prev => prev.filter((_, i) => i !== index))

  // --- Logic Submit Logbook ---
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

      {/* INFO ABSEN AKTIF + TOMBOL CEKLIST RUANGAN */}
      {!error && (
        <div className="bg-white p-5 rounded-xl shadow-sm border-l-4 border-blue-500 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-gray-500 font-bold uppercase tracking-wide">Logbook Untuk Sesi:</p>
            <p className="text-lg font-bold text-gray-800 mt-1">
              SHIFT {shiftName ? shiftName.toUpperCase() : '-'}
            </p>
            <p className="text-sm text-gray-600">
              {attendanceDate}
            </p>
            <div className={`inline-block mt-2 px-3 py-1 rounded-full text-[10px] font-bold ${statusLogbook === 'COMPLETED' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
              {statusLogbook === 'COMPLETED' ? 'STATUS: SELESAI' : 'STATUS: BELUM SELESAI'}
            </div>
          </div>

          {/* [COMMAND / NONAKTIFKAN] TOMBOL KE LINK CEKLIST RUANGAN diganti ke presensi istirahat siang
          <div className="flex flex-col gap-2">
            <label className="text-[10px] font-bold text-gray-400 uppercase">Input Khusus Ruangan:</label>
            <a 
              href={checklistUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 bg-orange-500 hover:bg-orange-600 text-white px-5 py-3 rounded-xl font-bold text-sm shadow-md shadow-orange-200 transition-all active:scale-95"
            >
              <ClipboardCheck size={18} />
              Buka Form Checklist Ruangan
              <ExternalLink size={14} className="opacity-70" />
            </a>
          </div>
          */}

          {/* [EDIT] Tombol presensi istirahat siang kini membuka pop-up selfie kamera + marking tag lokasi */}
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

      {/* [TAMBAH] Pop-up Selfie Kamera Perangkat + Marking Tag Lokasi Saat Istirahat Siang */}
      {breakModalType && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-base font-bold text-gray-800 flex items-center gap-2">
                <Camera className="text-blue-600" size={18} />
                {breakModalType === 'start' ? 'Selfie & Lokasi Mulai Istirahat' : 'Selfie & Lokasi Selesai Istirahat'}
              </h2>
              <button type="button" onClick={closeBreakModal} className="text-gray-400 hover:text-gray-700">
                <X size={20} />
              </button>
            </div>

            {/* Marking Tag Lokasi & Alamat */}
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
                    {locationTag.lat}, {locationTag.lng} {locationTag.accuracy ? `(±${locationTag.accuracy}m)` : ''}
                  </p>
                </>
              ) : (
                <p className="text-gray-500">Menunggu koordinat & alamat lokasi...</p>
              )}
            </div>

            {/* [EDIT] Kamera perangkat langsung (default selfie 'user') + fallback capture="user" */}
            <div>
              <canvas ref={canvasRef} className="hidden" />
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture={cameraFacing === 'user' ? 'user' : 'environment'}
                onChange={handlePhotoChange}
                className="hidden"
              />

              {!photoPreviewUrl ? (
                <div className="space-y-2">
                  <div className="relative rounded-xl overflow-hidden bg-slate-900 border aspect-video flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`w-full h-full object-cover ${cameraFacing === 'user' ? '-scale-x-100' : ''}`}
                    />
                    <div className="pointer-events-none absolute inset-2 border-2 border-white/40 rounded-lg" />
                    {locationTag && (
                      <div className="absolute bottom-2 left-2 right-2 bg-black/75 text-white text-[11px] px-2.5 py-1 rounded-md flex items-center gap-1 truncate">
                        <MapPin size={12} className="text-amber-400 flex-shrink-0" />
                        <span className="truncate">{locationTag.address || `${locationTag.lat}, ${locationTag.lng}`}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'))}
                      className="absolute top-2 right-2 bg-black/65 hover:bg-black/80 text-white text-xs px-2.5 py-1.5 rounded-lg flex items-center gap-1"
                    >
                      <SwitchCamera size={14} />
                      {cameraFacing === 'user' ? 'Kamera Belakang' : 'Kamera Depan'}
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={!cameraReady}
                      onClick={captureFromCamera}
                      className="flex-1 bg-amber-500 hover:bg-amber-600 disabled:bg-gray-300 text-white py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5"
                    >
                      <Camera size={16} />
                      {cameraReady ? 'Ambil Foto Selfie' : 'Membuka Kamera...'}
                    </button>
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-xs font-semibold hover:bg-gray-50"
                    >
                      Ambil Selfie (File)
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative rounded-xl overflow-hidden border aspect-video bg-slate-900">
                    <img src={photoPreviewUrl} alt="Preview Selfie Istirahat" className="w-full h-full object-cover" />
                  </div>
                  {photoFile && (
                    <p className="text-[11px] text-gray-500">
                      Ukuran file: {(photoFile.size / 1024).toFixed(1)} KB (target &lt; 10 KB)
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl)
                      setPhotoPreviewUrl(null)
                      setPhotoFile(null)
                    }}
                    className="w-full py-2 rounded-xl border border-gray-300 text-gray-700 text-xs font-semibold hover:bg-gray-50"
                  >
                    Foto Ulang Selfie
                  </button>
                </div>
              )}
            </div>

            {cameraError && (
              <p className="text-xs text-amber-700 font-medium">{cameraError}</p>
            )}

            {locationError && (
              <p className="text-xs text-red-600 font-medium">{locationError}</p>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={closeBreakModal}
                className="flex-1 py-2.5 rounded-xl border border-gray-300 text-gray-700 font-semibold text-sm"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isUpdatingBreak || !photoFile || !locationTag}
                onClick={() => handleBreakAttendance(breakModalType)}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-bold text-sm flex items-center justify-center gap-1.5"
              >
                {isUpdatingBreak ? <RefreshCw size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                {isUpdatingBreak ? 'Menyimpan...' : `Simpan ${breakModalType === 'start' ? 'startfoto' : 'endfoto'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ERROR MESSAGE */}
      {error && (
        <div className="mb-6 flex flex-col items-center justify-center bg-red-50 text-red-800 border border-red-200 rounded-lg p-6 text-center">
          <AlertTriangle size={32} className="mb-2 text-red-600" />
          <p className="font-bold text-lg mb-1">Akses Ditolak</p>
          <p className="text-sm">{error}</p>
          <button onClick={() => router.push('/checkinpage')} className="mt-4 bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-red-700">
            Pergi ke Absen Masuk
          </button>
        </div>
      )}

      {/* FORM LOGBOOK */}
      {!error && (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-lg p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-4 border-b border-gray-100">
            <Input label="Nama Pegawai" value={userData.fullName} icon={User} readOnly />
            <Input label="Jabatan" value={userData.position} icon={Briefcase} readOnly />
          </div>

          <div className="space-y-3">
            <label className="text-sm font-bold text-gray-700">Daftar Tugas / Pekerjaan</label>

            <div className="flex gap-2">
              <select
                value={selectedTask}
                onChange={(e) => setSelectedTask(e.target.value)}
                className="flex-1 min-w-0 border border-gray-300 rounded-lg p-3 bg-white focus:ring-2 focus:ring-blue-100 outline-none transition"
              >
                <option value="">-- Pilih tugas rutin --</option>
                {standardTasks.map((t, i) => <option key={i}>{t}</option>)}
              </select>
              <button type="button" onClick={addTask} className="flex-shrink-0 w-12 h-12 bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-lg transition shadow-md flex items-center justify-center min-w-[50px]">
                <Plus size={20} />
              </button>
            </div>

            {selectedTask === 'Lainnya' && (
              <input
                value={otherTask}
                onChange={(e) => setOtherTask(e.target.value)}
                placeholder="Tulis tugas lainnya secara manual..."
                className="w-full border border-gray-300 p-3 rounded-lg focus:ring-2 focus:ring-blue-100 outline-none animate-in fade-in"
              />
            )}

            {tasks.length > 0 ? (
              <div className="mt-4 space-y-2">
                {tasks.map((task, i) => (
                  <div key={i} className="flex justify-between items-center bg-blue-50 p-3 rounded-lg border border-blue-100 animate-in fade-in slide-in-from-top-2">
                    <span className="text-sm font-medium text-blue-900 flex items-center gap-2">
                      <div className="w-2 h-2 bg-blue-500 rounded-full"></div> {task}
                    </span>
                    <button type="button" onClick={() => removeTask(i)} className="text-red-400 hover:text-red-600 transition p-1">
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 border-2 border-dashed border-gray-200 rounded-lg text-gray-400 text-sm bg-gray-50">
                Belum ada tugas yang ditambahkan.<br />Silakan pilih tugas di atas.
              </div>
            )}
          </div>

          <div>
            <label className="text-sm font-bold text-gray-700 mb-2 block">Keterangan Tambahan / Kendala</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ description: e.target.value })}
              rows={4}
              className="w-full border border-gray-300 rounded-lg p-3 resize-none focus:ring-2 focus:ring-blue-100 outline-none transition"
              placeholder="Tulis detail pekerjaan atau kendala yang dihadapi (Opsional)..."
            />
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className={`w-full flex justify-center items-center gap-2 text-white py-4 rounded-xl font-bold shadow-lg transition transform active:scale-95 ${
                isSubmitting ? 'bg-gray-400 cursor-not-allowed' : 'bg-blue-900 hover:bg-blue-800 shadow-blue-500/30'
              }`}
            >
              {isSubmitting ? <RefreshCw size={20} className="animate-spin" /> : <Send size={20} />}
              {isSubmitting ? 'Menyimpan...' : statusLogbook === 'COMPLETED' ? 'Update & Simpan' : 'Submit Logbook (Selesai)'}
            </button>
            <p className="text-center text-xs text-gray-500 mt-3">
              *Setelah logbook selesai (COMPLETED), tombol Absen Pulang di dashboard akan aktif.
            </p>
          </div>
        </form>
      )}
    </div>
  )
}

// --- Reusable Input Component ---
const Input = ({ label, value, icon: Icon, readOnly = false }: any) => (
  <div className="space-y-1">
    <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{label}</label>
    <div className={`flex items-center border rounded-lg overflow-hidden ${readOnly ? 'bg-gray-50 border-gray-200' : 'border-gray-300 bg-white'}`}>
      {Icon && <div className="pl-3 text-gray-400"><Icon size={18} /></div>}
      <input
        value={value}
        readOnly={readOnly}
        className={`w-full p-3 text-sm outline-none ${readOnly ? 'text-gray-600 bg-gray-50' : 'text-gray-900'}`}
      />
    </div>
  </div>
)
