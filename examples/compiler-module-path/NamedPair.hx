import mira.Compiler;
import mira.HostEnvironment;
import mira.MiraError;
import mira.lex.Token;
import mira.studio.ExpressionImport;
import mira.syntax.Definition;
import mira.syntax.ExpressionOrigins;
import mira.emit.SourceLocations.GeneratedLocation;

// Opt-in bootstrap ABI for the trusted Mira namedPair result. No source,
// loader or parser is available here. Retire when the checker consumes
// Mira definitions and provenance directly. Never accept external JSON.
@:expose
class NamedPair {
    static function unsupported():Dynamic {
        throw new MiraError("Expected one unannotated exported atom per module",null,"unsupported_named_pair");
    }

    static function token(t:Dynamic,file:Null<String>):Token {
        return new Token(switch (t.kind) {
            case "Word": Word;
            case "Number": Number;
            default: unsupported();
        },t.value,t.line,t.column,file,t.endLine,t.endColumn);
    }

    static function definition(unit:Dynamic,path:String,file:Null<String>,prior:Null<String>,origins:ExpressionOrigins):Definition {
        // Mira has already restricted both units to one public atom.
        final item = unit.parsed.bodies[0];
        final d = item.definition;
        final symbol = unit.links.bodyExports[0];
        if (symbol.path != path || symbol.canonical != path + " / " + d.header.value.name) unsupported();
        final read = item.read.value;
        final node = read.expression;
        final body:mira.syntax.Expr = switch (node.tag) {
            case "AstNumeric" if (prior == null): ExpressionImport.restore(node,true);
            case "AstName" if (prior != null && node.value == prior): Name(prior);
            default: unsupported();
        };
        final origin = token(d.origin,file);
        final anchor = token(read.provenance[0].anchor,file);
        final result = new Definition(symbol.canonical,[],[],[anchor],origin);
        result.modulePath = path;
        result.isExported = true;
        if (prior != null) result.importedGlobals = [prior];
        result.nameTokens = [origin];
        result.body = origins.remember(body,anchor);
        return result;
    }

    public static function compile(pair:Dynamic,target:String):Dynamic {
        try {
            final paths:Array<String> = pair.graph.completed;
            final origins = new ExpressionOrigins();
            final leaf = definition(pair.dependency,paths[0],paths[0],null,origins);
            final root = definition(pair.entry,paths[1],null,leaf.name,origins);
            final locations:Array<GeneratedLocation> = [];
            final output = Compiler.transpileCheckedDefinitions([leaf,root],switch (target) {
                case "js": JavaScript;
                case "php": Php;
                default: throw new MiraError("Unknown target: " + target,null,"unsupported_target");
            },origins,new mira.types.TypeVisibility(),HostEnvironment.empty(),locations);
            return {ok:true,output:output,locations:locations};
        } catch (e:MiraError) {
            return {ok:false,diagnostic:e.diagnostic};
        }
    }
}
