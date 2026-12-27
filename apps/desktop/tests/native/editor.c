// A private display fixture. This window never reads or writes a user's files.
#include <gtk/gtk.h>

static void done(GtkWidget *widget, gpointer data) {
    (void)widget;
    gtk_entry_set_text(GTK_ENTRY(data), "Clicked");
    gtk_widget_grab_focus(GTK_WIDGET(data));
}

int main(int argc, char **argv) {
    gtk_init(&argc, &argv);
    GtkWidget *window = gtk_window_new(GTK_WINDOW_TOPLEVEL);
    gtk_window_set_title(GTK_WINDOW(window), "Disposable editor");
    GtkWidget *box = gtk_box_new(GTK_ORIENTATION_VERTICAL, 8);
    gtk_container_add(GTK_CONTAINER(window), box);
    GtkWidget *editor = gtk_entry_new();
    gtk_entry_set_text(GTK_ENTRY(editor), "Initial");
    gtk_box_pack_start(GTK_BOX(box), editor, TRUE, TRUE, 0);
    GtkWidget *password = gtk_entry_new();
    gtk_entry_set_visibility(GTK_ENTRY(password), FALSE);
    gtk_box_pack_start(GTK_BOX(box), password, TRUE, TRUE, 0);
    GtkWidget *button = gtk_button_new_with_label("Apply");
    gtk_box_pack_start(GTK_BOX(box), button, TRUE, TRUE, 0);
    g_signal_connect(button, "clicked", G_CALLBACK(done), editor);
    g_signal_connect(window, "destroy", G_CALLBACK(gtk_main_quit), NULL);
    gtk_widget_show_all(window);
    gtk_window_present(GTK_WINDOW(window));
    gtk_widget_grab_focus(editor);
    gtk_main();
    return 0;
}
