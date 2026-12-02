package mira.syntax;

import mira.Compiler;
import mira.HostEnvironment;
import mira.MiraError;
import mira.lex.Lexer;
import mira.lex.Token.SourceSpan;
import mira.resolve.ProviderBindings;

// Presentation-neutral source ranges. Version 1 intentionally annotates only
// resolved selector anchors, not every word in a multi-part selector or type.
class SemanticTokens {
    public static function inspect(source:String, ?host:HostEnvironment,
        ?readModule:String->Null<String>, ?providers:ProviderBindings):Dynamic {
        final comments:Array<SourceSpan> = [];
        final lexical = new Lexer(source).tokenize(comments);
        final ranges:Array<Dynamic> = [];
        final anchors = new Map<String,Dynamic>();
        for (token in lexical) {
            final kind = switch (token.kind) {
                case End: null;
                case Number: "number";
                case Text: "string";
                case Word: token.value == "true" || token.value == "false" ? "boolean"
                    : token.value == "_" ? "placeholder" : "word";
                case Symbol: "()[]{}:,;".indexOf(token.value) >= 0 ? "punctuation" : "operator";
            };
            if (kind == null) continue;
            final row:Dynamic = {kind:kind,line:token.line,column:token.column,
                endLine:token.endLine,endColumn:token.endColumn};
            ranges.push(row);
            anchors.set(token.line + ":" + token.column,row);
        }
        for (comment in comments) ranges.push({kind:"comment",line:comment.line,column:comment.column,
            endLine:comment.endLine,endColumn:comment.endColumn});
        var resolution = "resolved-selectors";
        var diagnostic:Dynamic = null;
        try {
            final report = Compiler.usages(source,host,readModule,null,providers);
            final occurrences:Array<Dynamic> = report.occurrences;
            for (occurrence in occurrences) {
                if (occurrence.file != null) continue;
                final anchor = anchors.get(occurrence.line + ":" + occurrence.column);
                if (anchor == null || anchor.endLine != occurrence.endLine || anchor.endColumn != occurrence.endColumn
                    || anchor.kind != "word" || occurrence.category == "unclassified") continue;
                anchor.kind = "selector-" + occurrence.category;
                anchor.symbol = occurrence.symbol;
                anchor.declaration = occurrence.declaration;
                anchor.usage = occurrence.kind;
            }
        } catch (error:MiraError) {
            resolution = "lexical";
            diagnostic = error.diagnostic;
        }
        ranges.sort(function(a,b) {
            final order = Reflect.compare(a.line,b.line);
            return order == 0 ? Reflect.compare(a.column,b.column) : order;
        });
        return {schemaVersion:1,resolution:resolution,diagnostic:diagnostic,ranges:ranges};
    }
}
