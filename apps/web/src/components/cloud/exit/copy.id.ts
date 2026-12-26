import type { ExitKey } from './copy.en.ts'

export const id: Record<ExitKey, string> = {
  title: 'Data Anda',
  exportAbout: 'Unduh percakapan pribadi Anda beserta file yang masih tersimpan di dalamnya.',
  export: 'Ekspor data saya',
  diskAbout: 'Unduh dokumen dari Komputer pribadi ini selagi siap digunakan.',
  diskInactive:
    'File hanya dapat diekspor saat Komputer siap digunakan. Melanjutkan Komputer akan memakai waktu Komputer.',
  diskExport: 'Ekspor file Komputer',
  diskScope:
    'Satu ZIP berisi dokumen, lembar kerja, presentasi, dan gambar di workspace pribadi Anda. Maksimal 256 file, 24 MiB per file, dan 64 MiB untuk seluruh ZIP.',
  diskExcluded:
    'Folder tersembunyi, lampiran impor, tautan, data masuk, dan file sistem tidak disertakan. Periksa dokumen Anda untuk memastikan tidak ada informasi sensitif.',
  diskSafe:
    'Waktu Komputer tetap berjalan. Unduhan bisa terhenti jika Komputer dijeda atau file berubah.',
  diskOmitted: '{files} item melewati batas ukuran, kedalaman folder, atau jumlah file.',
  documents: 'Dokumen',
  exportTitle: 'Ekspor data pribadi Anda',
  exportScope:
    'Satu ZIP berisi percakapan pribadi Anda di workspace ini, artefak, dan lampiran yang belum kedaluwarsa.',
  exportExcluded:
    'Tidak termasuk: percakapan dan file bersama, data masuk, pengaturan sistem, serta file yang hanya tersimpan di Komputer Anda. Minta Bot mengirim file tersebut kepada Anda lewat chat terlebih dahulu.',
  exportSafe: 'Ekspor tidak menyalakan Komputer atau memakai kredit.',
  prepare: 'Siapkan ekspor',
  preparing: 'Menyiapkan…',
  ready: 'Ekspor Anda sudah siap.',
  conversations: 'Percakapan',
  files: 'Lampiran',
  size: 'Ukuran',
  available: 'Tersedia sampai',
  omitted:
    'Tidak disertakan: {conversations} percakapan dan {files} lampiran yang tidak muat atau tidak dapat dibaca. Unduh dari chat masing-masing.',
  sensitive: 'ZIP ini tidak dienkripsi. Simpan di tempat yang aman.',
  download: 'Unduh ZIP',
  downloading: 'Mengunduh…',
  started: 'Unduhan dimulai. Periksa daftar unduhan di browser Anda.',
  saved: 'ZIP tersimpan.',
  saveFailed: 'ZIP tidak bisa disimpan. Periksa ruang penyimpanan atau pilih folder lain.',
  gone: 'Ekspor ini sudah tidak tersedia. Siapkan ekspor baru.',
  close: 'Tutup',
  cancel: 'Batal',
  deleteAbout: 'Hapus permanen Komputer pribadi Anda beserta semua yang tersimpan di dalamnya.',
  delete: 'Hapus Komputer',
  deleteTitle: 'Hapus Komputer pribadi sekarang?',
  workspace: 'Workspace',
  generation: 'Versi Komputer',
  lost: 'File, aplikasi, dan data masuk yang tersimpan di Komputer ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.',
  busy: 'Komputer Anda memiliki pekerjaan yang sedang berjalan atau menunggu. Penghapusan menghentikan semuanya.',
  stops:
    'Pekerjaan yang sedang berjalan langsung berhenti dan tautan ekspor yang ada tidak berlaku lagi.',
  kept: 'Percakapan, lampirannya, paket, dan catatan tagihan Anda tetap disimpan. Masing-masing mengikuti jadwal penyimpanan terpisah.',
  routines:
    'Routine yang terhubung ke Komputer ini tidak bisa berjalan setelah penghapusan. Periksa pengaturannya sebelum melanjutkan.',
  exportFirst:
    'Simpan file Komputer yang Anda perlukan terlebih dahulu. Ekspor percakapan hanya mencakup file yang tersimpan di aplikasi.',
  confirm: 'Ketik DELETE untuk mengonfirmasi',
  deleting: 'Mengirim…',
  changed: 'Komputer Anda berubah. Tutup dan tinjau kembali.',
  pending: 'Menunggu penghapusan. Status ini tetap tampil sampai Komputer dipastikan terhapus.',
  signIn:
    'Demi keamanan, tindakan ini memerlukan proses masuk dalam 10 menit terakhir. Keluar, masuk lagi, lalu kembali ke sini.',
  verify: 'Konfirmasi bahwa ini Anda untuk melanjutkan, lalu coba lagi.',
  failed: 'Permintaan ini tidak dapat dipastikan. Periksa koneksi Anda dan coba lagi.',
}
