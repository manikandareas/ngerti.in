using System;
using System.Windows.Forms;

// All data stays inside this disposable window.
public class Editor {
  [STAThread]
  static void Main() {
    Form window = new Form { Text = "Disposable editor", TopMost = true };
    TextBox field = new TextBox { Text = "Initial", Top = 8, TabIndex = 0 };
    TextBox password = new TextBox { UseSystemPasswordChar = true, Top = 46, TabIndex = 1 };
    Button button = new Button { Text = "Apply", Top = 84, TabIndex = 2 };
    window.Controls.AddRange(new Control[] { field, password, button });
    window.Shown += (sender, args) => { window.Activate(); field.Focus(); };
    button.Click += (sender, args) => { field.Text = "Clicked"; field.Focus(); };
    Application.Run(window);
  }
}
