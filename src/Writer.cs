using System;
using System.IO;
using System.Text;
using System.Collections.Generic;

// Local binary pipe. Every request has one five-byte response (status, file index).
// No file names or exception text leave this process on error.
internal static class Writer {
    const int Limit = 16 * 1024 * 1024;
    static readonly BinaryReader Input = new BinaryReader(Console.OpenStandardInput());
    static readonly BinaryWriter Output = new BinaryWriter(Console.OpenStandardOutput());
    static readonly List<FileStream> Files = new List<FileStream>();
    static readonly HashSet<int> Dirty = new HashSet<int>();
    static byte[] buffer = new byte[1024 * 1024];
    static int current = -1;

    static void Reply(byte status) {
        Output.Write(status);
        Output.Write(current);
        Output.Flush();
    }
    static void Require(bool ok) {
        if (!ok) throw new InvalidDataException();
    }
    static void ReadFully(Stream source, int count) {
        Require(count > 0 && count <= Limit);
        if (buffer.Length < count) buffer = new byte[count];
        int done = 0;
        while (done < count) {
            int n = source.Read(buffer, done, count - done);
            if (n == 0) throw new EndOfStreamException();
            done += n;
        }
    }
    static string ReadName() {
        int n = Input.ReadInt32();
        Require(n > 0 && n <= 131072);
        ReadFully(Input.BaseStream, n);
        string name = Encoding.UTF8.GetString(buffer, 0, n);
        Require(Path.IsPathRooted(name));
        return name;
    }
    static void Copy(FileStream file, int blocks, ref int total) {
        long from = Input.ReadInt64(), to = Input.ReadInt64();
        int count = Input.ReadInt32();
        Require(count > 0 && count <= (Limit - total) / blocks);
        int span = count * blocks;
        total += span;
        Require(from >= 0 && to >= 0 && from <= file.Length - span && to <= file.Length - span);
        long distance = Math.Abs(from - to);
        Require(distance >= count);
        file.Position = from;
        ReadFully(file, span);
        if (distance >= span) {
            file.Position = to;
            file.Write(buffer, 0, span);
            return;
        }
        // Process each block in the scheduler's dependency order on overlapping shifts.
        for (int i = 0; i < blocks; i++) {
            int offset = (to > from ? blocks - 1 - i : i) * count;
            file.Position = to + offset;
            file.Write(buffer, offset, count);
        }
    }
    static void Run() {
        Reply(1); // Process readiness is separate from acquiring potentially many handles.
        int n = Input.ReadInt32();
        bool move = n < 0;
        if (move) n = checked(-n);
        Require(n > 0 && n <= 1000000 && (!move || n % 2 == 0));
        for (current = 0; current < n; current++) {
            string name = ReadName();
            if ((File.GetAttributes(name) & FileAttributes.ReparsePoint) != 0) throw new InvalidDataException();
            if (move) {
                string target = ReadName();
                File.Move(name, target); // Never replace an existing destination.
                current++;
            } else {
                Files.Add(new FileStream(name, FileMode.Open, FileAccess.ReadWrite, FileShare.Read,
                    4096, FileOptions.RandomAccess));
            }
        }
        if (move) { Reply(1); return; }
        while (true) {
            Reply(1);
            current = Input.ReadInt32();
            long pos = Input.ReadInt64();
            int len = Input.ReadInt32();
            if (len == -3) return;
            if (len == -2) {
                foreach (int id in Dirty) { current = id; Files[id].Flush(true); }
                Dirty.Clear();
                continue;
            }
            Require(current >= 0 && current < Files.Count && pos >= 0);
            FileStream file = Files[current];
            if (len == -1) file.SetLength(pos);
            else {
                if (len == -4 || len == -5) {
                    Require(pos >= 1 && pos <= 16);
                    int total = 0;
                    if (len == -5) Copy(file, (int)pos, ref total);
                    else for (int i = 0; i < pos; i++) Copy(file, 1, ref total);
                } else {
                    Require(len > 0 && pos <= file.Length - len);
                    ReadFully(Input.BaseStream, len);
                    file.Position = pos;
                    file.Write(buffer, 0, len);
                }
                file.Flush(false);
            }
            Dirty.Add(current);
        }
    }
    static int Main() {
        try { Run(); return 0; }
        catch (Exception e) {
            int win = e.HResult & 65535;
            byte status = 5;
            if (e is UnauthorizedAccessException || win == 5) status = 3;
            else if (win == 32 || win == 33) status = 2;
            else if (win == 112 || win == 39) status = 7;
            else if (e is FileNotFoundException || e is DirectoryNotFoundException || e is InvalidDataException) status = 6;
            try { Reply(status); } catch (IOException) {}
            return 1;
        } finally {
            foreach (FileStream file in Files) file.Dispose();
        }
    }
}
