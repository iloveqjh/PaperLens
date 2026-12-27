using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Windows;
using System.Windows.Interop;
using D=System.Collections.Generic.Dictionary<string,object>;
using P=System.IO.Path;
namespace PaperLens {
static class Store {
    public static readonly string Root=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    // Source checkouts and portable packages share one audit implementation.
    public static readonly string Skill=P.Combine(File.Exists(P.Combine(Root,"build.ps1"))?P.GetDirectoryName(Root):Root,"skills","paper-data-audit");
    public static string Settings=P.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PaperLensStudio");
    public static string DefaultFolder=P.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments) ,"PaperLens Studio","报告");
    public static string Worker=P.Combine(Root,"runtime","python.exe");
    public static string Engine=P.Combine(Root,"engine","bridge.py");
    public static bool Ready {get{return File.Exists(Worker)&&File.Exists(Engine)&&File.Exists(P.Combine(Root,"runtime","packages","cv2","cv2.pyd"));}}
    static JavaScriptSerializer Serializer(){return new JavaScriptSerializer{MaxJsonLength=120*1024*1024,RecursionLimit=80};}
    public static T Parse<T>(string text){return Serializer().Deserialize<T>(text);}
    public static T Load<T>(string path){return Parse<T>(File.ReadAllText(path,Encoding.UTF8));}
    public static string ToJson(object d){return Serializer().Serialize(d);}
    public static void Save(string path,object data){Write(path,ToJson(data),new UTF8Encoding(false));}
    public static void Write(string path,string data,Encoding encoding){
        Directory.CreateDirectory(P.GetDirectoryName(path));
        string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        File.WriteAllText(temp,data,encoding);
        if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
    }
    public static string S(this D d,string key,string other=""){
        object v;return d!=null&&d.TryGetValue(key,out v)&&v!=null?Convert.ToString(v):other;
    }
    public static int Num(this D d,string key){int i;return int.TryParse(d.S(key),out i)?i:0;}
    public static D Obj(this D d,string key){object v; return d!=null&&d.TryGetValue(key,out v)&&v is D?(D)v:new D();}
    public static object[] Arr(this D d,string key){
        object v; if(d==null||!d.TryGetValue(key,out v))return new object[0];
        var seq=v as System.Collections.IEnumerable;return seq!=null&&!(v is string)?seq.Cast<object>().ToArray():new object[0];
    }
    public static D[] Docs(this D d,string key){return d.Arr(key).OfType<D>().ToArray();}
    public static string F(this D d,string key){return d.Num(key).ToString("N0",System.Globalization.CultureInfo.InvariantCulture);}
    public static string Time(this D d,string format="MM-dd  HH:mm"){
        DateTime dt;return DateTime.TryParse(d.S("time"),out dt)?dt.ToLocalTime().ToString(format):"—";
    }
    public static string Codex(){
        try{
            foreach(string parent in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')){
                if(String.IsNullOrWhiteSpace(parent)||!P.IsPathRooted(parent.Trim('"')))continue;
                string file=P.Combine(parent.Trim('"'),"codex.exe");
                if(File.Exists(file))return file;
            }
            using(var k=Registry.CurrentUser.OpenSubKey(@"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages")){
                if(k!=null)foreach(string n in k.GetSubKeyNames().Where(x=>x.StartsWith("OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)).OrderByDescending(x=>x)){
                    using(var app=k.OpenSubKey(n)){
                        var root=app==null?null:app.GetValue("PackageRootFolder") as string;
                        if(String.IsNullOrWhiteSpace(root))continue;
                        string file=P.Combine(root,"app","resources","codex.exe");if(File.Exists(file))return file;
                    }
                }
            }
        }catch(Exception){return "";}
        return "";
    }
    public static string SelectFolder(Window owner,string title,string start=null){
        var dlg=(IFileDialog)new FileDialogClass();
        try{
            dlg.SetOptions(0x20|0x40|0x800|0x1000|0x02000000);
            dlg.SetTitle(title);dlg.SetOkButtonLabel("选择文件夹");
            if(!string.IsNullOrEmpty(start)&&Directory.Exists(start)){
                IShellItem item;Guid iid=typeof(IShellItem).GUID;
                if(SHCreateItemFromParsingName(start,IntPtr.Zero,ref iid,out item)==0){
                    dlg.SetFolder(item);Marshal.ReleaseComObject(item);
                }
            }
            int code=dlg.Show(new WindowInteropHelper(owner).Handle);
            if((uint)code==0x800704C7)return null;
            Marshal.ThrowExceptionForHR(code);
            IShellItem result;dlg.GetResult(out result);
            IntPtr ptr;result.GetDisplayName(0x80058000,out ptr);
            try{return Marshal.PtrToStringUni(ptr);}finally{Marshal.FreeCoTaskMem(ptr);Marshal.ReleaseComObject(result);}
        }finally{Marshal.ReleaseComObject(dlg);}
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int SHCreateItemFromParsingName(string path,IntPtr ctx,ref Guid iid,out IShellItem item);
    [ComImport,Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class FileDialogClass{}
    [ComImport,InterfaceType(ComInterfaceType.InterfaceIsIUnknown),Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    interface IShellItem{
        void BindToHandler();void GetParent();void GetDisplayName(uint type,out IntPtr text);
    }
    [ComImport,InterfaceType(ComInterfaceType.InterfaceIsIUnknown),Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
    interface IFileDialog{
        [PreserveSig]int Show(IntPtr owner);
        void SetFileTypes();void SetFileTypeIndex();void GetFileTypeIndex();void Advise();void Unadvise();
        void SetOptions(uint opts);void GetOptions(out uint opts);void SetDefaultFolder(IShellItem folder);void SetFolder(IShellItem folder);
        void GetFolder();void GetCurrentSelection();void SetFileName();void GetFileName();
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s);void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
        void SetFileNameLabel();void GetResult(out IShellItem item);
    }
}
}