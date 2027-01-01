// One short-lived worker per approved application operation. Retain references
// to the original accessibility objects until exit. Never route text via X11
// focus, the clipboard or synthesized keys.
#include <atspi/atspi.h>
#include <limits.h>
#include <poll.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

static AtspiAccessible *window, *pinned;
static guint owner;
static int process_fd = -1;
static char executable[PATH_MAX], *title;
static GString *output;

static gboolean state(AtspiAccessible *object, AtspiStateType flag) {
    AtspiStateSet *states = atspi_accessible_get_state_set(object);
    if (!states) return FALSE;
    gboolean value = atspi_state_set_contains(states, flag);
    g_object_unref(states);
    return value;
}

static gboolean path_of(guint pid, char *path) {
    char file[64];
    struct stat st;
    g_snprintf(file, sizeof(file), "/proc/%u", pid);
    if (stat(file, &st) || st.st_uid != geteuid() || getuid() != geteuid() || !getuid()) return FALSE;
    g_snprintf(file, sizeof(file), "/proc/%u/exe", pid);
    ssize_t n = readlink(file, path, PATH_MAX-1);
    if (n < 1 || n >= PATH_MAX-1) return FALSE;
    path[n] = '\0';
    return g_utf8_validate(path,-1,NULL);
}

int ng_atspi_available(void) {
    atspi_set_timeout(750,1300);
    if (atspi_init() != 0) return FALSE;
    AtspiAccessible *desktop = atspi_get_desktop(0);
    return desktop && atspi_accessible_get_child_count(desktop,NULL) >= 0;
}

const char *ng_atspi_select(const char *app) {
    if (!ng_atspi_available()) return NULL;
    AtspiAccessible *desktop = atspi_get_desktop(0);
    int count = atspi_accessible_get_child_count(desktop,NULL);
    if (count > 256) return NULL;
    for (int i = 0; i < count; ++i) {
        AtspiAccessible *application = atspi_accessible_get_child_at_index(desktop,i,NULL);
        if (!application) continue;
        guint pid = atspi_accessible_get_process_id(application,NULL);
        char path[PATH_MAX];
        if (!pid || pid == (guint)getppid() || !path_of(pid,path) ||
            !strrchr(path,'/') || strcmp(strrchr(path,'/')+1,app)) continue;
        int n = atspi_accessible_get_child_count(application,NULL);
        if (n < 0 || n > 64) return NULL;
        for (int j=0; j<n; ++j) {
            AtspiAccessible *top = atspi_accessible_get_child_at_index(application,j,NULL);
            if (!top || !state(top,ATSPI_STATE_VISIBLE) || !state(top,ATSPI_STATE_SHOWING)) continue;
            AtspiRole role = atspi_accessible_get_role(top,NULL);
            if (role!=ATSPI_ROLE_FRAME && role!=ATSPI_ROLE_WINDOW && role!=ATSPI_ROLE_DIALOG) continue;
            if (window || atspi_accessible_get_process_id(top,NULL)!=pid) return NULL;
            window = top;
            owner = pid;
            process_fd = syscall(SYS_pidfd_open,pid,0);
            if (process_fd < 0) return NULL;
            g_strlcpy(executable,path,sizeof(executable));
            title = atspi_accessible_get_name(top,NULL);
        }
    }
    if (!window || !title || !*title || strlen(title)>512) return NULL;
    return g_strdup_printf("%s\n%s",executable,title);
}

// This check is repeated with the same pinned frame and PID before dispatch.
int ng_atspi_active(void) {
    if (!window) return FALSE;
    struct pollfd p = {.fd=process_fd,.events=POLLIN};
    char path[PATH_MAX];
    if (poll(&p,1,0) || !path_of(owner,path) || strcmp(path,executable)) return FALSE;
    atspi_accessible_clear_cache(window);
    char *current = atspi_accessible_get_name(window,NULL);
    gboolean valid = current && !strcmp(current,title) &&
        atspi_accessible_get_process_id(window,NULL)==owner &&
        state(window,ATSPI_STATE_ACTIVE) && state(window,ATSPI_STATE_SHOWING) &&
        !state(window,ATSPI_STATE_DEFUNCT);
    g_free(current);
    return valid;
}

static int budget;
static AtspiAccessible *found;

static gboolean visit(AtspiAccessible *node, int depth, const char *button, gboolean inspect) {
    if (--budget < 0 || depth > 20) return FALSE;
    if (!node || atspi_accessible_get_process_id(node,NULL)!=owner ||
        !state(node,ATSPI_STATE_SHOWING) || !state(node,ATSPI_STATE_VISIBLE)) return TRUE;
    AtspiRole role = atspi_accessible_get_role(node,NULL);
    if (role==ATSPI_ROLE_PASSWORD_TEXT || role==ATSPI_ROLE_TERMINAL ||
        role==ATSPI_ROLE_DOCUMENT_WEB || role==ATSPI_ROLE_EMBEDDED ||
        role==ATSPI_ROLE_INVALID || state(node,ATSPI_STATE_DEFUNCT)) return TRUE;
    gboolean editable = (role==ATSPI_ROLE_TEXT || role==ATSPI_ROLE_ENTRY) &&
        state(node,ATSPI_STATE_EDITABLE) && state(node,ATSPI_STATE_FOCUSED);
    gboolean push = role==ATSPI_ROLE_PUSH_BUTTON;
    char *name = push ? atspi_accessible_get_name(node,NULL) : NULL;
    if (inspect) {
        if (editable) g_string_append(output,"Focused text field\n");
        if (push && name && strlen(name)<=120) g_string_append_printf(output,"Button: %s\n",name);
    } else if ((button ? push && name && !strcmp(name,button) : editable) &&
               state(node,ATSPI_STATE_ENABLED) && state(node,ATSPI_STATE_SENSITIVE)) {
        if (found) return FALSE;
        found = node;
    }
    g_free(name);
    if (editable || push) return TRUE;
    int count = atspi_accessible_get_child_count(node,NULL);
    if (count<0 || count>budget) return FALSE;
    for (int i=0; i<count; ++i) {
        AtspiAccessible *child=atspi_accessible_get_child_at_index(node,i,NULL);
        if (!visit(child,depth+1,button,inspect)) return FALSE;
    }
    return TRUE;
}

int ng_atspi_prepare(const char *button, int inspect) {
    if (!ng_atspi_active()) return FALSE;
    output=g_string_new(NULL);
    found=NULL;
    budget=512;
    if (!visit(window,0,button,inspect) || (!inspect && !found)) return FALSE;
    pinned=found;
    return TRUE;
}

// Both stages re-resolve the exact accessible object. A changed focus,
// ambiguous label or withdrawn accessibility grant consumes the operation.
const char *ng_atspi_apply(const char *button, const char *text, int inspect) {
    AtspiAccessible *expected=pinned;
    if (!ng_atspi_prepare(button,inspect) || expected!=pinned || !ng_atspi_active()) return NULL;
    if (inspect) return output->len ? output->str : "No supported controls.";
    if (atspi_accessible_get_process_id(pinned,NULL)!=owner) return NULL;
    if (button) {
        AtspiAction *actions=atspi_accessible_get_action_iface(pinned);
        if (!actions || atspi_action_get_n_actions(actions,NULL)!=1) return NULL;
        const char *name=atspi_action_get_action_name(actions,0,NULL);
        if (!name || (strcmp(name,"click") && strcmp(name,"press") && strcmp(name,"activate"))) return NULL;
        return ng_atspi_active() && atspi_action_do_action(actions,0,NULL) ? "Button activated." : NULL;
    }
    if (!state(pinned,ATSPI_STATE_FOCUSED) || !state(pinned,ATSPI_STATE_EDITABLE)) return NULL;
    AtspiText *field=atspi_accessible_get_text_iface(pinned);
    if (!field) return NULL;
    int length=atspi_text_get_character_count(field,NULL);
    if (length<0 || length>8192) return NULL;
    if (!text) return atspi_text_get_text(field,0,length,NULL);
    AtspiEditableText *edit=atspi_accessible_get_editable_text_iface(pinned);
    if (!edit || !ng_atspi_active() || !state(pinned,ATSPI_STATE_FOCUSED) ||
        !atspi_editable_text_set_text_contents(edit,text,NULL)) return NULL;
    char *actual=atspi_text_get_text(field,0,-1,NULL);
    return actual && !strcmp(actual,text) ? "Text replaced and verified." : NULL;
}
