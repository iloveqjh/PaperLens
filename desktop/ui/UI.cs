using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Automation;
using System.Collections.Generic;
using System.Windows.Shapes;
using System.Windows.Controls.Primitives;
namespace PaperLens{
public partial class Lens : Window {
    string BG,Rail,Field,Ink,Soft,Muted,Edge,Tile,Accent,Opp;
    void Palette(){
        BG=light?"#FFFFFF":"#101011";Rail=light?"#F6F6F7":"#09090A";Field=light?"#F7F7F8":"#1C1C1E";
        Tile=light?"#EAEAEC":"#262628";Ink=light?"#101011":"#F5F5F6";Soft=light?"#444449":"#C6C6CB";
        Muted=light?"#66666D":"#99999F";Edge=light?"#DDDDDF":"#343437";Accent=light?"#151516":"#F8F8F9";Opp=light?"#FFFFFF":"#101011";
        Background=B(BG);
    }
    static readonly Dictionary<string,Brush> brushes=new Dictionary<string,Brush>();
    static Brush B(string s){if(!brushes.ContainsKey(s)){var b=(Brush)new BrushConverter().ConvertFromString(s);b.Freeze();brushes[s]=b;}return brushes[s];}
    static Thickness M(double l=0,double t=0,double r=0,double b=0){return new Thickness(l,t,r,b);}
    static T Space<T>(T x,double l=0,double t=0,double r=0,double b=0) where T:FrameworkElement{x.Margin=M(l,t,r,b);return x;}
    static T Middle<T>(T t) where T:FrameworkElement{t.VerticalAlignment=VerticalAlignment.Center;t.HorizontalAlignment=HorizontalAlignment.Center;return t;}
    static StackPanel V(params UIElement[] children){var s=new StackPanel();foreach(var child in children)if(child!=null)s.Children.Add(child);return s;}
    static StackPanel H(params UIElement[] children){var s=V(children);s.Orientation=Orientation.Horizontal;return s;}
    static Grid Row(params double[] widths){var g=new Grid();foreach(var n in widths)g.ColumnDefinitions.Add(new ColumnDefinition{Width=n<0?new GridLength(-n,GridUnitType.Star):n==0?GridLength.Auto:new GridLength(n)});return g;}
    static Grid Lines(params double[] widths){var g=new Grid();foreach(var n in widths)g.RowDefinitions.Add(new RowDefinition{Height=n<0?new GridLength(-n,GridUnitType.Star):n==0?GridLength.Auto:new GridLength(n)});return g;}
    static T Add<T>(Panel g,T t,int col=0,int row=0)where T:UIElement{Grid.SetColumn(t,col);Grid.SetRow(t,row);g.Children.Add(t);return t;}
    static Grid Pair(FrameworkElement a,FrameworkElement b){var g=Row(-1,0);Add(g,a);Add(g,b,1);return g;}
    static Border Box(UIElement x,string color,double rad=0,double pad=0,string stroke=null){
        return new Border{Child=x,Background=B(color),CornerRadius=new CornerRadius(rad),Padding=new Thickness(pad),BorderBrush=B(stroke??"Transparent"),BorderThickness=new Thickness(stroke==null?0:1)};
    }
    static FontFamily Sans=new FontFamily("Segoe UI, Microsoft YaHei UI, Microsoft YaHei");
    TextBlock T(string text,double size=14,string c=null,bool bold=false,bool wrap=false){
        var t=new TextBlock{Text=text??"",FontSize=size,Foreground=B(c??Ink),FontFamily=Sans,FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal,TextWrapping=wrap?TextWrapping.Wrap:TextWrapping.NoWrap,TextTrimming=wrap?TextTrimming.None:TextTrimming.CharacterEllipsis,VerticalAlignment=VerticalAlignment.Center};
        if(wrap)t.LineHeight=size*1.65;return t;
    }
    TextBlock Center(string txt,double size,string c=null,bool bold=false,bool wrap=false){
        var t=T(txt,size,c,bold,wrap);t.TextAlignment=TextAlignment.Center;return t;
    }
    Border Rule(){var b=Box(null,Edge);b.Height=1;return b;}
    static Dictionary<string,string> paths=new Dictionary<string,string>{
        {"plus","M12,4 V20 M4,12 H20"},{"new","M14,4 H6 Q3,4 3,7 V18 Q3,21 6,21 H17 Q20,21 20,18 V11 M10,14 L11,10 19,2 22,5 14,13 Z"},
        {"side","M4,4 H20 Q22,4 22,6 V18 Q22,20 20,20 H4 Q2,20 2,18 V6 Q2,4 4,4 Z M9,4 V20"},
        {"link","M10,13 A4,4 0 0 0 16,13 L20,9 A4.5,4.5 0 0 0 14,3 L11,6 M14,11 A4,4 0 0 0 8,11 L4,15 A4.5,4.5 0 0 0 10,21 L13,18"},
        {"history","M3,10 A9,9 0 1 1 4,17 M3,4 V10 H9 M12,7 V12 L16,14"},
        {"book","M3,5 Q7,3 12,6 Q17,3 21,5 V20 Q17,18 12,21 Q7,18 3,20 Z M12,6 V21"},
        {"help","M3,12 A9,9 0 1 1 21,12 A9,9 0 1 1 3,12 M9,9 C9,5 16,6 15,10 Q15,11 12,13 L12,14 M12,17 L12,17.15"},
        {"cog","M3,7 H7 M11,7 H21 M3,17 H13 M17,17 H21 M7,7 A2.4,2.4 0 1 1 11.8,7 A2.4,2.4 0 1 1 7,7 M12.2,17 A2.4,2.4 0 1 1 17,17 A2.4,2.4 0 1 1 12.2,17"},
        {"key","M12,14 A6,6 0 1 1 16,16 L10,22 H3 V17 Z M16.5,7.5 L16.5,7.7 M7,18 V21"},
        {"up","M12,20 V4 M5,11 L12,4 19,11"},{"right","M4,12 H20 M13,5 L20,12 13,19"},
        {"down","M6,9 L12,15 18,9"},{"check","M4,12 L9,17 20,6"},{"x","M5,5 L19,19 M19,5 L5,19"},
        {"sun","M7,12 A5,5 0 1 1 17,12 A5,5 0 1 1 7,12 M12,1 V3 M12,21 V23 M1,12 H3 M21,12 H23 M4,4 L5.5,5.5 M18.5,18.5 L20,20 M4,20 L5.5,18.5 M18.5,5.5 L20,4"},
        {"moon","M20,16 A9,9 0 1 1 8,4 A9,9 0 0 0 20,16 Z"},
        {"globe","M2.5,12 A9.5,9.5 0 1 1 21.5,12 A9.5,9.5 0 1 1 2.5,12 M2.5,12 H21.5 M12,2.5 C6,6 6,18 12,21.5 C18,18 18,6 12,2.5"},
        {"doc","M5,3 H14 L19,8 V21 H5 Z M14,3 V8 H19 M9,12 H15 M9,16 H14"},
        {"folder","M2,6 Q2,4 4,4 H9 L12,7 H20 Q22,7 22,9 V18 Q22,20 20,20 H4 Q2,20 2,18 Z M2,10 H22"},
        {"pic","M5,3 H19 Q21,3 21,5 V19 Q21,21 19,21 H5 Q3,21 3,19 V5 Q3,3 5,3 M3,18 L9,12 13,16 16,13 21,18 M15,8 A1.3,1.3 0 1 1 17.6,8 A1.3,1.3 0 1 1 15,8"},
        {"box","M3,5 H21 V19 H3 Z M3,10 H21 M10,5 V19"},
        {"play","M6,4 L20,12 6,20 Z"},{"save","M12,3 V15 M7,10 L12,15 17,10 M4,16 V21 H20 V16"},
        {"search","M3,10 A7.5,7.5 0 1 1 18,10 A7.5,7.5 0 1 1 3,10 M16,16 L21,21"},
        {"min","M5,12 H19"},{"max","M5,5 H19 V19 H5 Z"},{"arrow","M7,17 L18,6 M7,6 H18 V17"},
        {"back","M20,12 H4 M11,5 L4,12 11,19"},{"copy","M9,9 H20 V21 H9 Z M6,16 H3 V3 H15 V6"},
        {"star","M11,3 Q10,11 3,12 Q10,13 11,21 Q12,13 19,12 Q12,11 11,3 Z M19,2 V8 M16,5 H22"},
        {"paperclip","M17,6 L8,15 A2,2 0 0 0 11,18 L20,9 A4,4 0 0 0 14,3 L4,13 A6,6 0 0 0 13,21 L21,13"},
        {"stack","M2,7 L12,2 22,7 12,12 Z M2,12 L12,17 22,12 M2,17 L12,22 22,17"}
    };
    new static FrameworkElement Icon(string k,string c,double size=18,double sw=1.75){
        var img=new DrawingGroup();
        using(var ctx=img.Open()){
            ctx.DrawRectangle(Brushes.Transparent,null,new Rect(0,0,24,24));
            var pen=new Pen(B(c),sw){StartLineCap=PenLineCap.Round,EndLineCap=PenLineCap.Round,LineJoin=PenLineJoin.Round};
            ctx.DrawGeometry(null,pen,Geometry.Parse(paths[k]));
        }
        return new Image{Width=size,Height=size,Source=new DrawingImage(img)};
    }
    static Image Mark(double size,string c){
        var d=new DrawingGroup();
        using(var ctx=d.Open()){
            ctx.DrawRectangle(Brushes.Transparent,null,new Rect(0,0,100,100));
            ctx.DrawGeometry(B(c),null,Geometry.Parse("F1 M7,48 C7,25 25,7 48,7 H91 L78,20 H48 A28,28 0 0 0 20,48 V70 L7,83 Z M93,52 C93,75 75,93 52,93 H9 L22,80 H52 A28,28 0 0 0 80,52 V30 L93,17 Z M30,63 V48 A18,18 0 0 1 48,30 H63 Z M37,70 L70,37 V52 A18,18 0 0 1 52,70 Z"));
        }
        return new Image{Width=size,Height=size,Source=new DrawingImage(d)};
    }
    Button Btn(string name,Action run,string glyph=null,int style=0,double h=38,double fs=14,bool left=false){
        string fg=style==1?Opp:style==4?Soft:Ink;
        var b=new Button{Height=h,Background=B(style==1?Accent:style==3?Tile:"Transparent"),BorderBrush=B(style==2?Edge:"Transparent"),Tag=new CornerRadius(left?11:h/2),HorizontalContentAlignment=left?HorizontalAlignment.Left:HorizontalAlignment.Center};
        var content=H();
        if(glyph!=null)content.Children.Add(Space(Icon(glyph,fg,h>=40?19:17),0,0,name!=""?10:0));
        if(name!="")content.Children.Add(T(name,fs,fg,style==1));
        if(name==""){b.Width=h;b.Padding=new Thickness(0);}
        else b.Padding=M(left?14:style==2?16:12,0,left?12:style==2?16:12);
        b.Content=content;b.Click+=(s,e)=>run();AutomationProperties.SetName(b,name);return b;
    }
    Button Ico(string title,string glyph,Action a,double h=35,int style=0){
        var b=Btn("",a,glyph,style,h);b.ToolTip=title;AutomationProperties.SetName(b,title);return b;
    }
    Button WithDrop(string title,string glyph,Action<Button> f){
        Button b=null;b=Btn(title,()=>f(b),glyph,0,34,13);((StackPanel)b.Content).Children.Add(Space(Icon("down",Muted,13,2),6));return b;
    }
    void Menu(Button b,string[] labels,int selected,Action<int> pick){
        var list=V();var pop=new Popup{PlacementTarget=b,Placement=PlacementMode.Bottom,VerticalOffset=6,StaysOpen=false,AllowsTransparency=true};
        for(int i=0;i<labels.Length;i++){
            int k=i;var item=Btn(labels[i],()=>{pop.IsOpen=false;pick(k);},i==selected?"check":null,selected==i?3:0,39,14,true);
            item.MinWidth=158;list.Children.Add(item);
        }
        pop.Child=Box(list,Field,15,6,Edge);
        pop.PreviewKeyDown+=(s,e)=>{if(e.Key==Key.Escape)pop.IsOpen=false;};
        pop.IsOpen=true;
        if(list.Children.Count>0)((Button)list.Children[Math.Max(0,selected)]).Focus();
    }
    ScrollViewer Scroll(UIElement item){return new ScrollViewer{Content=item,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled,HorizontalContentAlignment=HorizontalAlignment.Stretch,PanningMode=PanningMode.VerticalOnly};}
    TextBox Input(string value,string label){
        var t=new TextBox{Text=value??"",Height=43,FontFamily=Sans,FontSize=14,Foreground=B(Ink),CaretBrush=B(Ink),Background=B(Field),Padding=M(13,0,12),BorderThickness=new Thickness(1),BorderBrush=B(Edge),VerticalContentAlignment=VerticalAlignment.Center,Template=(ControlTemplate)FindResource("Field")};
        AutomationProperties.SetName(t,label);
        t.GotKeyboardFocus+=(s,e)=>t.BorderBrush=B(Muted);t.LostKeyboardFocus+=(s,e)=>t.BorderBrush=B(Edge);
        return t;
    }
    void Toast(string txt){
        bubble.Child=T(txt,13,Opp,false,true);bubble.Visibility=Visibility.Visible;
        timeout.Stop();timeout.Start();
    }
    void Dismiss(){layer.Child=null;layer.Visibility=Visibility.Collapsed;escape=null;}
    Action escape;
    void Dialog(FrameworkElement body,double w=478,Action cancel=null){
        escape=cancel??Dismiss;
        var panel=Box(Scroll(body),BG,23,0,Edge);
        panel.MaxWidth=w;panel.VerticalAlignment=VerticalAlignment.Center;
        panel.Margin=new Thickness(18);
        layer.Child=panel;layer.Visibility=Visibility.Visible;
        KeyboardNavigation.SetTabNavigation(panel,KeyboardNavigationMode.Cycle);
        panel.Focusable=true;panel.Focus();
    }
    void Warn(string title,string message,Action go=null,string action="知道了"){
        var body=V(T(title,21,Ink,true),Space(T(message,14,Soft,false,true),0,12,0,24));
        var line=H();
        if(go!=null)line.Children.Add(Space(Btn("取消",Dismiss),0,0,6));
        line.Children.Add(Btn(action,()=>{Dismiss();if(go!=null)go();},null,1,40));
        line.HorizontalAlignment=HorizontalAlignment.Right;body.Children.Add(line);
        Dialog(Space(body,26,25,26,24),435);
    }
}
}
