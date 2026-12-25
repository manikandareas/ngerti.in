import type { ImpactKey } from './copy.en.ts'

export const id: Record<ImpactKey, string> = {
  payer: 'Komputer pribadi · Dibayar oleh {payer}',
  title: 'Perkiraan waktu komputer',
  setup: 'Pilih komputer dan kirim pesan pertama sebelum mengaktifkan pemeriksaan.',
  checkIns:
    'Pemeriksaan terjadwal mengikuti jam aktif Anda. Peringatan dan pemeriksaan manual bisa memakai waktu tambahan.',
  next: 'Jadwal berikutnya, {zone}',
  none: 'Tidak ada jadwal berikutnya.',
  invalid: 'Masukkan jadwal yang valid untuk melihat jadwal berikutnya.',
  length: 'Durasi per proses (perkiraan Anda)',
  minutes: '{n} mnt',
  total:
    'Hingga {runs} kali berjalan dan {time} waktu komputer sebelum {end}. Termasuk 2 menit idle setelah setiap proses.',
  outside: 'Tidak ada jadwal sebelum periode ini berakhir pada {end}.',
  webhook:
    'Jumlah proses webhook bergantung pada permintaan yang masuk, jadi totalnya tidak dapat dipastikan. Satu permintaan dapat memakai sekitar {time}, termasuk 2 menit idle.',
  capacity: 'Waktu yang tersedia cukup untuk sekitar {n} permintaan terpisah.',
  available: 'Tersedia saat ini: {time}',
  unknown:
    'Waktu yang tersedia tidak dapat diperiksa. Biarkan Routine ini dijeda jika ingin meninjaunya dulu.',
  inactive: 'Tidak ada periode Cloud yang aktif, jadi totalnya tidak dapat diperkirakan.',
  short:
    'Routine ini mungkin memerlukan waktu komputer lebih banyak dari yang tersedia. Kurangi frekuensinya atau biarkan dijeda sampai Anda siap.',
  scope:
    'Berlaku jika Routine ini berjalan di komputer dalam paket Cloud Anda. Chat dan Routine lain memakai waktu yang sama. Kredit AI bervariasi dan tidak termasuk.',
  savePaused: 'Simpan dan jeda',
}
