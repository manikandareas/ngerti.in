// Keep the Darwin kinfo_proc layout in the platform SDK, not a Rust replica.
#include <sys/types.h>
#include <sys/sysctl.h>
#include <stdlib.h>
#include <stdint.h>

struct process_row {
    int32_t pid, parent, group;
    uint64_t rss, started;
};

size_t ngertiin_processes(struct process_row *rows, size_t capacity) {
    int mib[] = { CTL_KERN, KERN_PROC, KERN_PROC_ALL, 0 };
    size_t bytes = 0;
    if (sysctl(mib, 4, NULL, &bytes, NULL, 0) || !bytes) return 0;
    bytes += 32 * sizeof(struct kinfo_proc);
    if (bytes / sizeof(struct kinfo_proc) > capacity)
        return bytes / sizeof(struct kinfo_proc);
    struct kinfo_proc *table = malloc(bytes);
    if (!table) return 0;
    size_t count = 0;
    if (!sysctl(mib, 4, table, &bytes, NULL, 0)) {
        for (size_t i = 0; i < bytes / sizeof(*table); ++i) {
            const struct kinfo_proc *p = &table[i];
            if (p->kp_proc.p_pid <= 1) continue;
            rows[count++] = (struct process_row){
                p->kp_proc.p_pid, p->kp_eproc.e_ppid, p->kp_eproc.e_pgid, 0,
                (uint64_t)p->kp_proc.p_starttime.tv_sec * 1000000 + p->kp_proc.p_starttime.tv_usec
            };
        }
    }
    free(table);
    return count;
}
