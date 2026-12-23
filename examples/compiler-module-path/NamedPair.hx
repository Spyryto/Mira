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
        throw new MiraError("Unsupported named arithmetic expression",null,"unsupported_named_pair");
    }

    static function token(t:Dynamic,file:Null<String>):Token {
        return new Token(switch (t.kind) {
            case "Word": Word;
            case "Number": Number;
            case "Symbol": Symbol;
            default: unsupported();
        },t.value,t.line,t.column,file,t.endLine,t.endColumn);
    }

    // The operator and operand tables are distinct. Index by AST path,
    // never by spelling: two reads of the same import have separate origins.
    static function definition(item:Dynamic,path:String,file:Null<String>,imports:Array<String>,origins:ExpressionOrigins,?earlier:Map<String,String>):Definition {
        final d = item.definition;
        final read = item.read.value;
        final tokens = [for (t in (cast d.body.value:Array<Dynamic>)) token(t,file)];
        final sites = new Map<String,Dynamic>();
        for (table in [read.provenance,read.operators])
            for (site in (cast table:Array<Dynamic>)) {
                final key = (cast site.path:Array<Int>).join(".");
                if (sites.exists(key)) unsupported();
                sites.set(key,site);
            }
        function restore(node:Dynamic,key:String):mira.syntax.Expr {
            final site = sites.get(key);
            if (site == null || site.first < 0 || site.next > tokens.length || site.next <= site.first) unsupported();
            final v:Dynamic = node.value;
            final body:mira.syntax.Expr = switch (node.tag) {
                case "AstNumeric": ExpressionImport.restore(node,true);
                case "AstName" if (imports.contains(v) ||
                    (earlier != null && earlier.exists(v) && earlier.get(v) == site.anchor.value)): Name(v);
                case "AstBinary" if (v.symbol == site.anchor.value):
                    final prefix = key == "" ? "" : key + ".";
                    Binary(v.symbol,restore(v.left,prefix+"0"),restore(v.right,prefix+"1"));
                default: unsupported();
            };
            return origins.rememberRange(body,token(site.anchor,file),tokens[site.first],tokens[(cast site.next:Int)-1]);
        }
        final origin = token(d.origin,file);
        final result = new Definition(d.header.value.name,[],[],tokens,origin);
        result.modulePath = path;
        result.isExported = true;
        result.importedGlobals = imports;
        result.nameTokens = [origin];
        result.body = restore(read.expression,"");
        return result.canonical();
    }

    public static function compile(pair:Dynamic,target:String):Dynamic {
        try {
            final paths:Array<String> = pair.graph.completed;
            final origins = new ExpressionOrigins();
            // Validate Mira's canonical reads against the transferred prefix.
            // Keep this prefix separate from Root's selected imports.
            final definitions:Array<Definition> = [];
            final earlier = new Map<String,String>();
            for (item in (cast pair.dependency.parsed.bodies:Array<Dynamic>)) {
                final leaf = definition(item,paths[0],paths[0],[],origins,earlier);
                definitions.push(leaf);
                earlier.set(leaf.name,leaf.origin.value);
            }
            final exported = [for (leaf in definitions) leaf.name];
            final imports = [for (g in (cast pair.entry.links.symbols.globals:Array<Dynamic>))
                if (exported.contains(g.canonical)) (cast g.canonical:String)];
            definitions.push(definition(pair.entry.parsed.bodies[0],paths[1],null,imports,origins));
            final locations:Array<GeneratedLocation> = [];
            final output = Compiler.transpileCheckedDefinitions(definitions,switch (target) {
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
