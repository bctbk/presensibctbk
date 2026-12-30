'use client';

import { Clock, ArrowLeft } from 'lucide-react';
import React, { useState, useEffect, useCallback } from 'react';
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
  const [location, setLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [address, setAddress] = useState<string>('Mencari alamat...');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locationStatus, setLocationStatus] = useState<string>('Mencari lokasi...');
  const [shift, setShift] = useState<'pagi' | 'malam'>('pagi');
  const [todayDate, setTodayDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [todayDateWib, setTodayDateWib] = useState<string>(() => getTodayWIB());

  const [userId, setUserId] = useState<string | null>(null);
  const [canCheckIn, setCanCheckIn] = useState(true);

  // --- Realtime clock (render setelah mounted agar bebas hydration mismatch) ---
  useEffect(() => {
    setMounted(true);
    setCurrentTime(new Date());
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // --- Reset otomatis setiap hari ---
  useEffect(() => {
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
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [todayDate]);

  // --- Ambil lokasi GPS ---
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

  // --- Ambil user ID saat login ---
  useEffect(() => {
    const fetchUser = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) setUserId(user.id);
    };
    fetchUser();
  }, []);

  // --- Cek apakah user sudah absen hari ini ---
  useEffect(() => {
    const checkAttendance = async () => {
      if (!userId) return;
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

  // --- HANDLE CHECK-IN ---
  const handleCheckIn = async () => {
    if (!location || distance === null) {
      return toast.error('Lokasi belum terdeteksi.');
    }

    const isWithinRadius = distance <= OFFICE_LOCATION.radius_m;
    const isCityMatch =
      !OFFICE_LOCATION.city ||
      address.toLowerCase().includes(OFFICE_LOCATION.city.toLowerCase()) ||
      isWithinRadius;

    if (!isWithinRadius) {
      return toast.error('Lokasi di luar radius kantor.');
    }
    if (!isCityMatch) {
      return toast.error('Lokasi di luar area kantor.');
    }

    setIsSubmitting(true);
    try {
      if (!userId) throw new Error('Anda belum login.');

      const { data: profileCheck } = await supabase
        .from('profiles')
        .select('id, position')
        .eq('id', userId)
        .single();

      const userPos = profileCheck?.position?.toUpperCase() || '';
      const now = new Date();
      let lockTime = '06:00:00';

      if (shift === 'pagi') {
        // if (userPos.includes('SATPAM')) {
        //   lockTime = '07:05:00';
        // } else if (userPos.includes('CS')) {
        //   lockTime = '07:30:00';
        // } else {
        //   lockTime = '08:00:00';
        // }
        lockTime = '06:30:00';
      } else {
        // if (userPos.includes('SATPAM')) {
        //   lockTime = '18:05:00';
        // } else {
        //   lockTime = '19:00:00';
        // }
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
          },
        ])
        .select('id')
        .single();

      if (attendanceError) throw attendanceError;

      // ================= RANDOM VERIFIKASI 5% PER MINGGU =================
      const startYear = new Date(now.getFullYear(), 0, 1);
      const days = Math.floor((now.getTime() - startYear.getTime()) / 86400000);
      const weekNumber = Math.ceil((days + startYear.getDay() + 1) / 7);
      const numericId = Number(attendanceData.id);
      const randomVerify = Number.isFinite(numericId)
        ? (numericId + weekNumber) % 100 < 5
        : false;

      await supabase.from('logbooks').insert([
        {
          user_id: userId,
          attendance_id: attendanceData.id,
          shift,
          log_date: todayDateWib,
          description: '',
          activity_name: randomVerify ? 'random' : 'system',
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
          <h2
            suppressHydrationWarning
            className="text-5xl font-extrabold text-gray-900 mb-1"
          >
            {mounted ? formattedTime : '--:--:--'}
          </h2>
          <p suppressHydrationWarning className="text-md text-gray-500">
            {mounted ? formattedDate : 'Memuat tanggal...'}
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl shadow-md border mb-4">
          <label className="font-semibold text-gray-700">Pilih Shift:</label>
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
          <p className="font-semibold text-gray-700 mb-1">
            Status Lokasi (max {OFFICE_LOCATION.radius_m}m dari kantor ):
          </p>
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

        {!canCheckIn && (
          <p className="mt-2 text-center text-xs text-amber-700">
            Tombol terkunci karena sudah tercatat absen untuk tanggal {todayDateWib} (shift {shift}).
          </p>
        )}
      </main>
    </div>
  );
}
