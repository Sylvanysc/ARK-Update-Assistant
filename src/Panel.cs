using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// The controller owns the service and authorizes closing. Its URL travels
// only over the inherited input pipe, never in a file or command line.
class Panel : Form {
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 [DllImport("kernel32.dll")] static extern bool AttachConsole(uint id);
 [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
 [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList(uint[] list,uint length);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int command);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);

 readonly WebView2 view = new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=Color.FromArgb(242,245,244)};
 readonly Timer startup = new Timer{Interval=18000};
 readonly string url,origin;
 readonly bool english;
 readonly float scale;
 Rectangle normal;
 bool ready,mini,maximized,ending;
 IntPtr console;
 int result=1;
 readonly StreamReader input;
 readonly StreamWriter output;

 [STAThread] static int Main(){
  try {
   SetProcessDPIAware();
   Application.EnableVisualStyles();
   var reader=new StreamReader(Console.OpenStandardInput());
   var writer=new StreamWriter(Console.OpenStandardOutput(),new System.Text.UTF8Encoding(false)){AutoFlush=true};
   var route=reader.ReadLine();
   if(route==null || !System.Text.RegularExpressions.Regex.IsMatch(route,@"^http://127\.0\.0\.1:\d{1,5}/#[a-f0-9]{64}$"))return 2;
   using(var form=new Panel(route,reader.ReadLine()=="en",reader,writer)){
    Application.Run(form);
    return form.result;
   }
  } catch {return 1;}
 }
 Panel(string route,bool en,StreamReader reader,StreamWriter writer){
  url=route;origin=new Uri(url).GetLeftPart(UriPartial.Authority);
  english=en;input=reader;output=writer;
  Text=en?"ARK Update Assistant":"ARK 更新助手";
  StartPosition=FormStartPosition.CenterScreen;
  Controls.Add(view);
  using(var g=CreateGraphics())scale=g.DpiX/96f;
  ClientSize=Fit(1220,930);
  MinimumSize=new Size((int)(380*scale),(int)(220*scale));
  startup.Tick+=delegate{Finish(1);};
  Shown+=Start;
  FormClosing+=(o,e)=>{
   if(ending || (e.CloseReason!=CloseReason.UserClosing && e.CloseReason!=CloseReason.TaskManagerClosing))return;
   e.Cancel=true;
   Send("close");
  };
  FormClosed+=delegate{startup.Dispose();RevealConsole();};
#if PANEL_TEST
  ShowInTaskbar=false;Opacity=0;
#endif
 }
 Size Fit(int width,int height){
  var area=Screen.FromControl(this).WorkingArea;
  return new Size(Math.Min(area.Width-24,(int)(width*scale)),Math.Min(area.Height-52,(int)(height*scale)));
 }
 void Finish(int code){
  if(ending || IsDisposed)return;
  ending=true;result=code;Close();
 }
 void Send(string line){
  try{output.WriteLine(line);}catch{Finish(1);}
 }
 void RevealConsole(){
  if(console!=IntPtr.Zero)ShowWindow(console,5);
 }
 void SetCompact(bool value){
  if(value==mini)return;
  mini=value;
  if(mini){
   maximized=WindowState==FormWindowState.Maximized;
   normal=WindowState==FormWindowState.Normal?Bounds:RestoreBounds;
   WindowState=FormWindowState.Normal;
   ClientSize=Fit(448,190);
   TopMost=true;
  }else{
   TopMost=false;
   Bounds=normal;
   if(maximized)WindowState=FormWindowState.Maximized;
  }
  if(WindowState==FormWindowState.Normal){
   var area=Screen.FromControl(this).WorkingArea;
   Location=new Point(Math.Max(area.Left,Math.Min(Left,area.Right-Width)),Math.Max(area.Top,Math.Min(Top,area.Bottom-Height)));
  }
 }
 async void Listen(){
  try{
   while(!ending){
    string cmd=await Task.Run(()=>input.ReadLine());
    if(ending)return;
    if(cmd==null || cmd=="exit"){Finish(0);return;}
    if(cmd=="busy"){
     if(MessageBox.Show(this,english?"A task is running. Minimize and continue?":"任务正在运行。是否最小化窗口并继续？",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
      WindowState=FormWindowState.Minimized;
    }
    if(cmd=="prompt"){RevealConsole();if(console!=IntPtr.Zero)SetForegroundWindow(console);}
    if(cmd=="resume" && console!=IntPtr.Zero)ShowWindow(console,0);
    if(cmd=="browser")LaunchBrowser();
#if PANEL_TEST
    if(cmd.StartsWith("test "))await Test(cmd.Substring(5));
#endif
   }
  }catch{Finish(1);}
 }
 void LaunchBrowser(){
  try{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});Send("opened");}
  catch{RevealConsole();Send("manual");}
 }
 async void Start(object sender,EventArgs args){
  startup.Start();Listen();
  try {
   // Leave a shared terminal alone when launched from an existing shell.
   if(AttachConsole(0xffffffff) && GetConsoleProcessList(new uint[3],3)==2 && IsWindowVisible(GetConsoleWindow()))
    console=GetConsoleWindow();
   var profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ARK-Update-Assistant","WebView2");
   var env=await CoreWebView2Environment.CreateAsync(null,profile);
   if(ending)return;
   await view.EnsureCoreWebView2Async(env);
   if(ending)return;
   var core=view.CoreWebView2;
   Configure(core,false);
   core.NewWindowRequested+=NewWindow;
   core.NavigationCompleted+=(o,e)=>{if(!e.IsSuccess&&!ending)Finish(1);};
   core.ProcessFailed+=(o,e)=>{
    if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
       e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)Finish(1);
   };
   core.WebMessageReceived+=(o,e)=>{
    if(e.Source!=origin+"/")return;
    string m=e.TryGetWebMessageAsString();
    if(m=="ready" && mini)SetCompact(false);
    if(m=="ready"&&!ready){
     ready=true;startup.Stop();
     if(console!=IntPtr.Zero)ShowWindow(console,0);
     Send("ready");
    }
    if(!ready)return;
    if(m=="mini"||m=="full")SetCompact(m=="mini");
    if(m=="browser")LaunchBrowser();
   };
   core.Navigate(url);
  }catch{Finish(1);}
 }
 void Configure(CoreWebView2 c,bool terminal){
  c.Settings.AreDevToolsEnabled=false;
  c.Settings.IsStatusBarEnabled=false;
  c.Settings.AreDefaultContextMenusEnabled=false;
  c.Settings.IsZoomControlEnabled=false;
  c.NavigationStarting+=(o,e)=>{
   if(terminal ? e.Uri!=origin+"/terminal" && e.Uri!=origin+"/terminal#demo" :
       e.Uri!=url && e.Uri!=origin+"/")e.Cancel=true;
  };
  if(terminal)c.NewWindowRequested+=(o,e)=>e.Handled=true;
 }
 async void NewWindow(object sender,CoreWebView2NewWindowRequestedEventArgs e){
  e.Handled=true;
  if(e.Uri!=origin+"/terminal" && e.Uri!=origin+"/terminal#demo"){
   Uri link;
   if(e.IsUserInitiated && Uri.TryCreate(e.Uri,UriKind.Absolute,out link) && link.Scheme=="https" &&
      link.Host=="github.com" && link.AbsolutePath.StartsWith("/Sylvanysc/ARK-Update-Assistant",StringComparison.Ordinal)){
    try{Process.Start(new ProcessStartInfo(link.AbsoluteUri){UseShellExecute=true});}
    catch{MessageBox.Show(this,english?"Could not open browser.":"无法打开浏览器。",Text);}
   }
   return;
  }
  var hold=e.GetDeferral();
  var window=new Form{Text=english?"ARK · Live terminal":"ARK · 实时终端",ClientSize=Fit(920,610),StartPosition=FormStartPosition.CenterParent};
  try{
   var child=new WebView2{Dock=DockStyle.Fill};
   window.Controls.Add(child);
#if PANEL_TEST
   window.Opacity=0;window.ShowInTaskbar=false;
#endif
   window.Show(this);
   await child.EnsureCoreWebView2Async(view.CoreWebView2.Environment);
   if(ending||window.IsDisposed)return;
   Configure(child.CoreWebView2,true);
   child.CoreWebView2.WindowCloseRequested+=delegate{window.Close();};
   e.NewWindow=child.CoreWebView2;

  }catch{window.Dispose();}
  finally{hold.Complete();}
 }
#if PANEL_TEST
 async Task Test(string command){
  if(command=="layout"){Send("layout "+ClientSize.Width+" "+ClientSize.Height+" "+mini+" "+TopMost+" "+(OwnedForms.Length>0));return;}
  if(command=="crash"){Finish(1);return;}
  if(command=="close"){Close();return;}
  if(command=="capture"){
   using(var file=File.Create(mini?"native-mini.png":"native-full.png"))
    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
   Send("captured");return;
  }
  if(command=="terminal"){
   foreach(Form win in OwnedForms)if(win.Controls[0] is WebView2){
    Send("value "+await ((WebView2)win.Controls[0]).CoreWebView2.ExecuteScriptAsync("document.querySelector('#phase')?.textContent"));return;
   }
   Send("missing");return;
  }
  Send("value "+await view.CoreWebView2.ExecuteScriptAsync(command));
 }
#endif
}
