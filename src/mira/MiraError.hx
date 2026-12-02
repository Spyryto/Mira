package mira;

import mira.lex.Token;

class MiraError extends haxe.Exception {
    public final diagnostic:Dynamic;

    public function addRelated(role:String, token:Token):Void {
        final span = token.expression;
        if (!Reflect.hasField(diagnostic,"related")) diagnostic.related = [];
        final related:Array<Dynamic> = diagnostic.related;
        related.push({role:role,file:token.file,line:span == null ? token.line : span.line,
            column:span == null ? token.column : span.column,
            endLine:span == null ? token.endLine : span.endLine,
            endColumn:span == null ? token.endColumn : span.endColumn});
    }

    public function new(message:String, ?token:Token, code:String = "source_error") {
        if (token != null) {
            super(message + " at " + (token.file == null ? "" : token.file + ":") + token.line + ":" + token.column);
        } else {
            super(message);
        }
        diagnostic = {code:code, message:message, file:token == null ? null : token.file,
            line:token == null ? null : token.line, column:token == null ? null : token.column,
            endLine:token == null ? null : token.endLine, endColumn:token == null ? null : token.endColumn};
        if (token != null && token.expression != null)
            diagnostic.expression = token.expression;
    }
}
