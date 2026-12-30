'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ArrowLeft, Camera, Clock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { toast } from 'react-hot-toast';

const OFFICE_LOCATION: {
  latitude: number;
  longitude: number;
  radius_m: number;
  city: string;
} = JSON.parse(
  process.env.NEXT_PUBLIC_LOCATION || `{
    "latitude":5.179003,
    "longitude":97.149272,
    "radius_m":200,
    "city":"lhokseumawe"
  }`
);

const WIB_OFFSET = 7 * 60 * 60 * 1000;

const getTodayWIB = () =>
  new Date(Date.now() + WIB_OFFSET).toISOString().split('T')[0];

export default function CheckInPage() {
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date>(() => new Date());
  const [todayDate, setTodayDate] = useState<string>('');
  const [todayDateWib, setTodayDateWib] = useState<string>('');

  const [location, setLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [address, setAddress] = useState('Mencari alamat...');
  const [locationStatus, setLocationStatus] = useState('Mencari lokasi...');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [shift, setShift] = useState<'pagi' | 'malam'>('pagi');
  const [userId, setUserId] = useState<string | null>(null);
  const [canCheckIn, setCanCheckIn] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [photo, setPhoto] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    setTodayDate(new Date().toISOString().split('T')[0]);
    setTodayDateWib(getTodayWIB());
  }, []);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!todayDate) return;

    const timer = setInterval(() => {
      const now = new Date();
      const todayStr = now.toISOString().split('T')[0];
      if (todayStr !== todayDate) {
        setTodayDate(todayStr);
        setTodayDateWib(getTodayWIB());
        setLocation(null);
        setDistance(null);
        setAddress('Mencari alamat...');
        setLocationStatus('Mencari lokasi...');
        setIsSubmitting(false);
        setPhoto(null);
      }
    }, 60000);

    return () => clearInterval(timer);
  }, [todayDate]);

  const fetchLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation tidak didukung browser ini.');
      return;
    }

    setLocationStatus('Mengambil lokasi...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setLocation({ lat, lon });

        const R = 6371e3;
        const φ1 = (OFFICE_LOCATION.latitude * Math.PI) / 180;
        const φ2 = (lat * Math.PI) / 180;
        const Δφ = ((lat - OFFICE_LOCATION.latitude) * Math.PI) / 180;
        const Δλ = ((lon - OFFICE_LOCATION.longitude) * Math.PI) / 180;
        const a =
          Math.sin(Δφ / 2) ** 2 +
          Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const dist = R * c;
        setDistance(dist);

        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`
          );
          const data = await res.json();
          setAddress(data.display_name || 'Alamat tidak ditemukan');
        } catch {
          setAddress('Gagal mendapatkan alamat');
        }

        if (dist <= OFFICE_LOCATION.radius_m) {
          setLocationStatus('Lokasi valid (dalam radius kantor)');
        } else {
          setLocationStatus('Di luar radius kantor');
        }
      },
      () => {
        setLocationStatus('Gagal mendapatkan lokasi.');
      }
    );
  }, []);

  useEffect(() => {
    fetchLocation();
  }, [fetchLocation]);

  useEffect(() => {
    const fetchUser = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) setUserId(user.id);
    };
    fetchUser();
  }, []);

  useEffect(() => {
    const checkAttendance = async () => {
      if (!userId || !todayDateWib) return;
      const { data, error } = await supabase
        .from('attendances')
        .select('id')
        .eq('user_id', userId)
        .eq('attendance_date', todayDateWib)
        .eq('shift', shift)
        .maybeSingle();

      if (error) {
        console.error('Gagal cek absensi:', error.message);
        return;
      }
      setCanCheckIn(!data);
    };
    checkAttendance();
  }, [todayDateWib, shift, userId]);

  const openCamera = async () => {
    try {
      stopCameraStream();
      setCameraOpen(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      console.error(err);
      setCameraOpen(false);
      toast.error('Kamera tidak dapat diakses. Pastikan izin kamera diaktifkan.');
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const TARGET_WIDTH = 540;
    const TARGET_HEIGHT = 720;
    canvas.width = TARGET_WIDTH;
    canvas.height = TARGET_HEIGHT;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const now = new Date();
    const dateText = now.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    });
    const timeText = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
    const latText = location?.lat ? location.lat.toFixed(5) : '-';
    const lonText = location?.lon ? location.lon.toFixed(5) : '-';
    const distanceText = distance !== null ? `${distance.toFixed(1)} meter` : '-';
    const shortAddress = address ? address.substring(0, 38) : 'Lokasi tidak tersedia';

    ctx.drawImage(video, 0, 0, TARGET_WIDTH, TARGET_HEIGHT);

    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, TARGET_HEIGHT - 200, TARGET_WIDTH, 200);

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'black';
    ctx.shadowBlur = 4;

    ctx.font = 'bold 30px Arial';
    ctx.fillText('SMART PPNPN', 20, TARGET_HEIGHT - 160);

    ctx.font = '24px Arial';
    ctx.fillText(`${dateText} ${timeText} WIB`, 20, TARGET_HEIGHT - 120);
    ctx.fillText(`${latText}, ${lonText}`, 20, TARGET_HEIGHT - 90);
    ctx.fillText(`Jarak: ${distanceText}`, 20, TARGET_HEIGHT - 60);
    ctx.fillText(shortAddress, 20, TARGET_HEIGHT - 30);

    const compressedImage = canvas.toDataURL('image/jpeg', 0.7);
    setPhoto(compressedImage);
    setCameraOpen(false);
    stopCameraStream();
  };

  const handleCheckIn = async () => {
    if (!location || distance === null) {
      return toast.error('Lokasi belum terdeteksi.');
    }

    if (!photo) {
      return toast.error('Silakan ambil foto terlebih dahulu.');
    }

    const isWithinRadius = distance <= OFFICE_LOCATION.radius_m;
    const isCityMatch =
      !OFFICE_LOCATION.city ||
      address.toLowerCase().includes(OFFICE_LOCATION.city.toLowerCase()) ||
      isWithinRadius;

    if (!isWithinRadius || !isCityMatch) {
      return toast.error('Lokasi di luar area kantor.');
    }

    setIsSubmitting(true);

    try {
      if (!userId) throw new Error('Anda belum login.');

      const response = await fetch(photo);
      const blob = await response.blob();
      const fileName = `${userId}_in_${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('attendance-photos')
        .upload(fileName, blob, { contentType: 'image/jpeg' });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage
        .from('attendance-photos')
        .getPublicUrl(fileName);

      const photoUrl = publicUrlData.publicUrl;

      const { data: profileCheck } = await supabase
        .from('profiles')
        .select('position')
        .eq('id', userId)
        .single();

      const userPos = profileCheck?.position?.toUpperCase() || '';
      const now = new Date();
      let lockTime = '06:30:00';

      if (shift === 'pagi') {
        // if (userPos.includes('SATPAM')) lockTime = '07:05:00';
        // else if (userPos.includes('CS')) lockTime = '07:30:00';
        // else lockTime = '08:00:00';
        lockTime = '06:30:00';
      } else {
        // if (userPos.includes('SATPAM')) lockTime = '18:05:00';
        // else lockTime = '19:00:00';
        lockTime = '17:30:00';
      }

      const shiftStart = new Date(`${todayDateWib}T${lockTime}+07:00`);
      const statusAbsen = now > shiftStart ? 'Terlambat' : 'Hadir';

      const lateMinutes = Math.max(
        0,
        Math.floor((now.getTime() - shiftStart.getTime()) / 60000)
      );

      if (statusAbsen === 'Terlambat') {
        const confirmLate = window.confirm(
          `Anda terlambat ${lateMinutes} menit. Tetap lanjutkan?`
        );
        if (!confirmLate) {
          setIsSubmitting(false);
          return;
        }
      }

      const { data: attendanceData, error: attendanceError } = await supabase
        .from('attendances')
        .insert([
          {
            user_id: userId,
            attendance_date: todayDateWib,
            shift,
            shift_start: shiftStart.toISOString(),
            shift_end:
              shift === 'pagi'
                ? new Date(`${todayDateWib}T17:30:00+07:00`).toISOString()
                : new Date(
                    new Date(`${todayDateWib}T00:00:00+07:00`).getTime() +
                      86400000 +
                      7 * 3600000
                  ).toISOString(),
            check_in: now.toISOString(),
            status: statusAbsen,
            check_in_location: address,
            check_in_latitude: location.lat,
            check_in_longitude: location.lon,
            check_in_distance_m: distance,
            check_in_photo: photoUrl,
          },
        ])
        .select('id')
        .single();

      if (attendanceError) throw attendanceError;

      await supabase.from('logbooks').insert([
        {
          user_id: userId,
          attendance_id: attendanceData.id,
          shift,
          log_date: todayDateWib,
          description: '',
          status: 'IN_PROGRESS',
        },
      ]);

      toast.success(`Absen ${shift} berhasil (${statusAbsen})`);
      setCanCheckIn(false);
      router.replace('/dashboard');
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan absen.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formattedTime = currentTime.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Jakarta',
  });

  const formattedDate = currentTime.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });

  if (!mounted) return null;

  const isButtonDisabled = isSubmitting || !canCheckIn;

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-blue-900 text-white p-4 shadow-lg flex items-center">
        <button
          type="button"
          onClick={() => router.back()}
          className="p-1 mr-4 text-white hover:text-gray-300 transition"
        >
          <ArrowLeft size={24} />
        </button>
        <h1 className="text-xl font-bold">Absen Masuk</h1>
      </header>

      <main className="p-6">
        <div className="bg-white p-8 rounded-xl shadow-lg mb-8 text-center">
          <Clock size={48} className="text-gray-700 mx-auto mb-4" />
          <p className="text-lg font-semibold text-gray-700">Waktu Saat Ini</p>
          <h2 suppressHydrationWarning className="text-5xl font-extrabold text-gray-900 mb-1">
            {formattedTime}
          </h2>
          <p suppressHydrationWarning className="text-md text-gray-500">
            {formattedDate}
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-md border mb-4">
          <label className="font-semibold text-gray-700">Pilih Shift</label>
          <select
            value={shift}
            onChange={(e) => setShift(e.target.value as 'pagi' | 'malam')}
            className="mt-2 w-full border p-2 rounded-lg"
          >
            <option value="pagi">Shift Pagi</option>
            <option value="malam">Shift Malam</option>
          </select>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-md border mb-5">
          <p className="font-semibold text-gray-700 mb-1">Status Lokasi</p>
          <p
            className={`text-sm ${
              distance !== null && distance <= OFFICE_LOCATION.radius_m
                ? 'text-green-600'
                : 'text-red-600'
            }`}
          >
            {locationStatus}
          </p>
          {distance !== null && (
            <p className="mt-1 text-sm text-gray-600">
              Jarak dari kantor: <b>{distance.toFixed(1)} meter</b>
            </p>
          )}
          <p className="mt-2 text-sm text-gray-600">
            <b>Alamat:</b>
            <br />
            {address}
          </p>
          <button
            type="button"
            onClick={fetchLocation}
            className="mt-3 bg-blue-900 text-white text-sm py-2 px-3 rounded-lg"
          >
            Ambil Ulang Lokasi
          </button>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-md border mb-5">
          <div className="flex items-center gap-2 mb-3">
            <Camera size={20} />
            <p className="font-semibold text-gray-700">Foto Presensi</p>
          </div>

          {!photo && !cameraOpen && (
            <button
              type="button"
              onClick={openCamera}
              className="bg-green-600 text-white px-4 py-2 rounded-lg"
            >
              Buka Kamera
            </button>
          )}

          {cameraOpen && (
            <div className="space-y-3">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full rounded-lg border bg-black"
              />
              <button
                type="button"
                onClick={capturePhoto}
                className="bg-blue-900 text-white px-4 py-2 rounded-lg"
              >
                Ambil Foto
              </button>
            </div>
          )}

          {photo && (
            <div className="space-y-3">
              <img src={photo} alt="Preview" className="w-full rounded-lg border" />
              <button
                type="button"
                onClick={() => {
                  setPhoto(null);
                  openCamera();
                }}
                className="bg-yellow-500 text-white px-4 py-2 rounded-lg"
              >
                Ambil Ulang
              </button>
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />
        </div>

        <button
          type="button"
          onClick={handleCheckIn}
          disabled={isButtonDisabled}
          className={`w-full py-4 text-white font-extrabold rounded-xl transition duration-300 shadow-xl ${
            isButtonDisabled
              ? 'bg-gray-400 cursor-not-allowed'
              : 'bg-blue-900 hover:bg-blue-800'
          }`}
        >
          {isSubmitting
            ? 'Memproses...'
            : !canCheckIn
              ? `Sudah absen shift ${shift}`
              : 'SUBMIT ABSEN MASUK'}
        </button>
      </main>
    </div>
  );
}
