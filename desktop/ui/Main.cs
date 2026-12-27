using System;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Shell;
using System.IO;
using System.Windows.Threading;
using System.Reflection;
using System.Diagnostics;
using D=System.Collections.Generic.Dictionary<string,object>;
using P=System.IO.Path;
[assembly:AssemblyTitle("PaperLens")]
[assembly:AssemblyProduct("PaperLens")]
[assembly:AssemblyVersion("2.0.0.0")]
[assembly:AssemblyFileVersion("2.0.0.0")]
namespace PaperLens {
public partial class Lens{
    [STAThread]public static int Main(string[] args){
        try{
            var app=new Application();
            using(var f=Assembly.GetExecutingAssembly().GetManifestResourceStream("Theme.xaml"))
                app.Resources=(ResourceDictionary)XamlReader.Load(f);
            var win=new Lens();
            app.DispatcherUnhandledException+=(s,e)=>{
                if(e.Exception is OutOfMemoryException)return;
                e.Handled=true;MessageBox.Show(win,"操作未完成。请检查材料和目录权限。\n"+e.Exception.Message,"PaperLens");
            };
            return app.Run(win);
        }catch(Exception e){
            MessageBox.Show("无法启动 PaperLens，请完整解压后再试。\n"+e.Message);
            return 1;
        }
    }
    Grid root,body;Border layer,bubble;
    bool light,compact,done,closing;
    DispatcherTimer timeout=new DispatcherTimer{Interval=TimeSpan.FromSeconds(3.8)};
    string page="home";
    bool Narrow{get{return compact||WidthNow<990;}}
    double WidthNow{get{return root!=null&&root.ActualWidth>0?root.ActualWidth:Width;}}
    string PrefFile{get{return P.Combine(Store.Settings,"settings.json");}}
    public Lens(){
        Title="PaperLens";FontFamily=Sans;Width=Math.Min(1260,Math.Max(800,SystemParameters.WorkArea.Width-60));
        Height=Math.Min(812,Math.Max(562,SystemParameters.WorkArea.Height-56));MinWidth=790;MinHeight=540;
        WindowStartupLocation=WindowStartupLocation.CenterScreen;
        WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.CanResize;
        WindowChrome.SetWindowChrome(this,new WindowChrome{CaptionHeight=0,ResizeBorderThickness=new Thickness(5),GlassFrameThickness=new Thickness(0),CornerRadius=new CornerRadius(0),UseAeroCaptionButtons=false});
        TextOptions.SetTextFormattingMode(this,TextFormattingMode.Ideal);
        UseLayoutRounding=true;SnapsToDevicePixels=true;
        root=new Grid();Content=root;
        LoadPrefs();Palette();ReadHistory();
        timeout.Tick+=(s,e)=>{timeout.Stop();bubble.Visibility=Visibility.Collapsed;};
        StateChanged+=(s,e)=>root.Margin=new Thickness(WindowState==WindowState.Maximized?7:0);
        Closing+=(s,e)=>{
            if(busy&&!closing){e.Cancel=true;StopAsk(true);return;}
            closing=true;SavePrefs();
        };
        bool wasSmall=Width<990;
        SizeChanged+=(s,e)=>{
            bool now=e.NewSize.Width<990;
            if(now!=wasSmall&&IsLoaded&&layer.Visibility!=Visibility.Visible){wasSmall=now;Nav(page);}
        };
        PreviewKeyDown+=(s,e)=>{
            if(e.Key==Key.Escape&&escape!=null){e.Handled=true;escape();return;}
            if(layer.Visibility==Visibility.Visible)return;
            if(e.Key==Key.F1){Tutorial();e.Handled=true;}
            if(Keyboard.Modifiers==ModifierKeys.Control){
                if(e.Key==Key.N){New();e.Handled=true;}
                if(e.Key==Key.O&&!busy){Choose(false);e.Handled=true;}
                if(e.Key==Key.L&&page=="home"&&!busy){entry.Focus();entry.SelectAll();e.Handled=true;}
            }
        };
        AllowDrop=true;
        PreviewDragOver+=(s,e)=>{if(e.Data.GetDataPresent(DataFormats.FileDrop)){e.Effects=busy||layer.Visibility==Visibility.Visible?DragDropEffects.None:DragDropEffects.Copy;e.Handled=true;}};
        PreviewDrop+=(s,e)=>{if(!busy&&layer.Visibility!=Visibility.Visible&&e.Data.GetDataPresent(DataFormats.FileDrop)){Attach((string[])e.Data.GetData(DataFormats.FileDrop));e.Handled=true;}};
        Nav("home");
        Loaded+=(s,e)=>{
            if(!Store.Ready||!File.Exists(P.Combine(Store.Skill,"SKILL.md")))Warn("需要完整程序文件","请把整个 Windows 便携包解压到一个文件夹，再运行里面的 PaperLens.exe。");
            else if(!done)Tutorial();else if(entry!=null)entry.Focus();
            if(!string.IsNullOrEmpty(loadNotice))Toast(loadNotice);
        };
    }
    void Flip(){light=!light;Palette();SavePrefs();Nav(page);}
    void Maximize(){WindowState=WindowState==WindowState.Maximized?WindowState.Normal:WindowState.Maximized;}
    FrameworkElement Bar(){
        var line=Row(-1,0);
        line.Background=Brushes.Transparent;
        var grip=Box(null,"Transparent");
        grip.MouseLeftButtonDown+=(s,e)=>{if(e.ClickCount==2)Maximize();else if(e.LeftButton==MouseButtonState.Pressed)DragMove();};
        Add(line,grip);
        var unit=H();
        unit.Children.Add(Space(Ico(light?"切换深色":"切换浅色",light?"moon":"sun",Flip,34,4),0,0,14));
        foreach(var b in new[]{Ico("最小化","min",()=>WindowState=WindowState.Minimized,34,4),Ico("最大化 / 还原","max",Maximize,34,4),Ico("关闭","x",Close,34,4)}){b.Width=44;b.Tag=new CornerRadius(7);unit.Children.Add(b);}
        Add(line,Space(unit,0,0,8),1).VerticalAlignment=VerticalAlignment.Center;
        return line;
    }
    void Nav(string target){
        if(target=="result"&&report==null)target="home";
        page=target;
        root.Children.Clear();root.Background=B(BG);
        var shell=Add(root,Row(Narrow?70:222,-1));
        Add(shell,Box(Side(),Rail));
        var area=Add(shell,Lines(49,-1),1);Add(area,Bar());
        body=Add(area,new Grid(),0,1);
        if(target=="home")Add(body,busy?Progress():Home());
        if(target=="history")Add(body,History());
        if(target=="result")Add(body,Results());
        if(target=="methods")Add(body,Methods());
        layer=Add(root,Box(null,light?"#70000000":"#A5000000"));Dismiss();
        bubble=Add(root,Box(null,Accent,15,14));bubble.MaxWidth=552;bubble.VerticalAlignment=VerticalAlignment.Bottom;
        bubble.HorizontalAlignment=HorizontalAlignment.Center;bubble.Margin=M(24,0,24,30);bubble.Visibility=Visibility.Collapsed;
    }
    FrameworkElement Side(){
        bool mini=Narrow;
        var shell=Lines(58,0,-1,0);
        Action fold=()=>{if(WidthNow<990){Toast("拉宽窗口可展开侧栏");return;}compact=!compact;SavePrefs();Nav(page);};
        var header=mini?(FrameworkElement)Middle(Ico("展开侧栏","side",fold,37)):Space(Pair(H(Mark(30,Ink),Space(T("PaperLens",19,Ink,true),9)),Ico("收起侧栏","side",fold,34,4)),7,0,1);
        Add(shell,header);
        var head=V();
        Action<string,string,Action,int> item=(text,icon,action,style)=>{
            var b=mini?Ico(text,icon,action,42,style):Btn(text,action,icon,style,42,14,true);
            if(style==1)b.Tag=new CornerRadius(22);
            head.Children.Add(Space(b,0,0,0,style==1?15:3));
        };
        item(busy?"查看进度":"新建复核",busy?"history":"new",New,1);
        item("复核记录","history",()=>Nav("history"),page=="history"?3:4);
        item("方法库","book",()=>Nav("methods"),page=="methods"?3:4);
        Add(shell,Space(head,0,17),0,1);
        if(!mini&&history.Count!=0){
            var recent=V(Space(T("最近",12,Muted),14,25,0,8));
            foreach(var fn in history.Take(7)){
                var h=fn;var b=Btn("",()=>Open(h.Dir),null,h.Dir==reportDir&&page=="result"?3:4,39,14,true);
                b.Width=double.NaN;b.Padding=M(14,0,10);b.HorizontalContentAlignment=HorizontalAlignment.Stretch;
                b.Content=T(h.Name,13,Soft);b.ToolTip=h.Name;recent.Children.Add(b);
            }
            Add(shell,Scroll(recent),0,2);
        }
        head=V();
        item("新手引导","help",Tutorial,4);
        item("模型设置","cog",()=>Settings(false),4);
        Add(shell,Space(head,0,0,0,14),0,3);
        shell.Margin=M(12,0,12);return shell;
    }
    void New(){
        if(!busy){input="";pathsIn=new string[0];journal=0;}
        Nav("home");if(!busy)entry.Focus();
    }
    void OpenFile(string file){
        try{if(!File.Exists(file)&&!Directory.Exists(file))throw new IOException();Process.Start(new ProcessStartInfo(file){UseShellExecute=true});}
        catch{Toast("打开失败，请确认文件仍在原位置");}
    }
    void CopyText(string s){try{Clipboard.SetText(s);Toast("已复制");}catch{Toast("剪贴板正在使用，请重试");}}
}
}
